import { BrokerFactory } from '#database/factories/broker_factory'
import { CaseEntryFactory } from '#database/factories/case_entry_factory'
import { FamilyProfileFactory } from '#database/factories/family_profile_factory'
import { UserFactory } from '#database/factories/user_factory'
import AuthorityUnconfirmedException from '#exceptions/authority_unconfirmed_exception'
import GdprErasureNotification from '#mails/gdpr_erasure_notification'
import VerificationAlertNotification from '#mails/verification_alert_notification'
import BrokerCase from '#models/broker_case'
import FamilyProfile from '#models/family_profile'
import { DeadlineService } from '#services/deadline_service'
import { ErasurePlannerService } from '#services/erasure_planner_service'
import { GdprTemplateService } from '#services/gdpr_template_service'
import { ImapReplyService } from '#services/imap_reply_service'
import { ReplyParserService } from '#services/reply_parser_service'
import testUtils from '@adonisjs/core/services/test_utils'
import lucidDb from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'

test.group('Case architecture, encryption, and monthly planner', (group) => {
  group.each.setup(() => testUtils.db().wrapInGlobalTransaction())

  test('encrypts family PII at rest in SQLite and decrypts transparently via Lucid', async ({
    assert,
  }) => {
    const user = await UserFactory.merge({
      fullName: 'Encryption Tester',
      email: 'enc@example.com',
    }).create()

    const profile = await FamilyProfileFactory.merge({
      userId: user.id,
      slug: 'enc-test',
      fullName: 'Alex Murphy',
      emailsJson: JSON.stringify(['alex.secret@example.com']),
      aliasesJson: JSON.stringify(['A. Secret']),
      ukCity: 'London',
      ukPostcode: 'SW1A 1AA',
      ieCity: 'Dublin',
      ieEircode: 'D02 X285',
      jurisdiction: 'both',
      disclosureLevel: 'minimal',
    }).create()

    // Raw SQLite row must hold ciphertext, NOT plaintext PII
    const rawRow = await lucidDb.from('family_profiles').where('id', profile.id).first()
    assert.notInclude(String(rawRow.emails_json), 'alex.secret@example.com')
    assert.notEqual(String(rawRow.uk_postcode), 'SW1A 1AA')
    assert.notEqual(String(rawRow.ie_eircode), 'D02 X285')

    // Reloaded model decrypts seamlessly
    const reloaded = await FamilyProfile.findOrFail(profile.id)
    assert.deepEqual(reloaded.emails, ['alex.secret@example.com'])
    assert.equal(reloaded.ukPostcode, 'SW1A 1AA')
    assert.equal(reloaded.ieEircode, 'D02 X285')
  })

  test('matches replies to earlier refs, alerts on verification links, and auto-flags rotten brokers', async ({
    assert,
    db,
  }) => {
    using fake = mail.fake()

    const user = await UserFactory.merge({
      fullName: 'Kevin Operator',
      email: 'kevin.operator@example.com',
    }).create()
    const profile = await FamilyProfileFactory.merge({
      userId: user.id,
      slug: 'mum-case',
      fullName: "Mary O'Brien",
      emailsJson: JSON.stringify(['mum@example.com']),
      agentName: "Kevin O'Brien",
      agentRelationship: 'Authorised Representative',
      authorityConfirmedAt: null,
    }).create()

    const planner = new ErasurePlannerService(new GdprTemplateService(), new DeadlineService())
    await assert.rejects(
      () => planner.queueBatch({ profile, tier: 'core', dryRun: false, limit: 5 }),
      AuthorityUnconfirmedException.message
    )

    profile.authorityConfirmedAt = DateTime.utc()
    await profile.save()

    const broker = await BrokerFactory.merge({
      slug: 'case-broker-uk',
      name: 'Case Broker UK',
      privacyEmail: 'dpo@casebroker.example',
      recheckDays: 60,
    }).create()

    const t0 = DateTime.utc(2026, 1, 15, 12, 0)
    const queued = await planner.queueBatch({
      profile,
      tier: 'core',
      dryRun: false,
      limit: 5,
      selectedBrokerIds: [broker.id],
      now: t0,
    })
    await planner.processQueuedBatch(queued, t0)
    fake.mails.assertSent(GdprErasureNotification)

    const brokerCase = await BrokerCase.findByOrFail('broker_id', broker.id)
    const initialRef = brokerCase.lastRefId

    // Simulate a follow-up entry with a newer ref on the SAME BrokerCase
    const followupRef = 'BE-20260220-CASEBROKER-9999'
    brokerCase.lastRefId = followupRef
    await brokerCase.save()
    await CaseEntryFactory.merge({
      brokerCaseId: brokerCase.id,
      entryType: 'outbound_email',
      refId: followupRef,
      recipientOrSender: broker.privacyEmail,
      subject: 'Follow-up',
      bodySnippet: 'followup',
      occurredAt: t0.plus({ months: 1, days: 5 }),
      reviewedAt: t0.plus({ months: 1, days: 5 }),
    }).create()

    // Broker replies to the INITIAL ref — must still update the single BrokerCase!
    const replies = new ImapReplyService(new ReplyParserService())
    const outcomes = await replies.recordInboundReply({
      messageId: '<verify-old-ref@casebroker.example>',
      sender: 'dpo@casebroker.example',
      subject: `Re: [REF:${initialRef}]`,
      body: 'Please click the link below to verify your identity: https://privacy.casebroker.example/confirm?t=123',
      receivedAt: t0.plus({ months: 1, days: 6 }),
      userId: user.id,
    })
    assert.equal(outcomes.length, 1)
    assert.equal(outcomes[0].verificationUrl, 'https://privacy.casebroker.example/confirm?t=123')

    await db.assertHas('broker_cases', {
      id: brokerCase.id,
      needs_review: 1,
      suggested_status: 'awaiting_verification',
      verification_url: 'https://privacy.casebroker.example/confirm?t=123',
    })

    // Durable verification digest emails operator once and stamps alerted_at
    const alerted = await replies.sendPendingVerificationDigest(
      'kevin.operator@example.com',
      user.id
    )
    assert.equal(alerted, 1)
    fake.mails.assertSent(VerificationAlertNotification)

    const alertedAgain = await replies.sendPendingVerificationDigest(
      'kevin.operator@example.com',
      user.id
    )
    assert.equal(alertedAgain, 0)

    // Two bounces auto-flag the broker as needsRegistryUpdate globally
    await planner.recordBrokerBounce(broker)
    assert.isFalse(Boolean(broker.needsRegistryUpdate))
    await planner.recordBrokerBounce(broker)
    await db.assertHas('brokers', { id: broker.id, bounce_count: 2, needs_registry_update: 1 })
  })
})
