import { resolveSqliteFilename } from '#config/database'
import { BrokerFactory } from '#database/factories/broker_factory'
import { CaseEntryFactory } from '#database/factories/case_entry_factory'
import { FamilyProfileFactory } from '#database/factories/family_profile_factory'
import { UserFactory } from '#database/factories/user_factory'
import GdprErasureNotification from '#mails/gdpr_erasure_notification'
import BrokerCase from '#models/broker_case'
import FamilyProfile from '#models/family_profile'
import { DeadlineService } from '#services/deadline_service'
import {
  ErasurePlannerService,
  isFatalTransportConfigError,
  isHardRecipientBounce,
} from '#services/erasure_planner_service'
import { GdprTemplateService } from '#services/gdpr_template_service'
import { ImapReplyService } from '#services/imap_reply_service'
import { ReplyParserService } from '#services/reply_parser_service'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'

test.group('P0, P1, and house-skill regressions', (group) => {
  group.each.setup(() => testUtils.db().wrapInGlobalTransaction())

  test('authenticates through real login/logout routes and renders guest home cleanly', async ({
    client,
    assert,
  }) => {
    const guestHome = await client.visit('home')
    guestHome.assertStatus(200)
    assert.include(guestHome.text(), 'Data Broker Removal Tool')

    await UserFactory.merge({
      fullName: 'Real Auth Operator',
      email: 'real.auth@example.com',
    }).create()

    const loginResponse = await client
      .visit('session.store')
      .withCsrfToken()
      .form({ email: 'REAL.AUTH@example.com', password: 'password123' })
      .redirects(0)
    loginResponse.assertStatus(302)
    assert.equal(loginResponse.header('location'), '/dashboard')

    // Rate limiter blocks brute-force login attempts after 5 tries
    for (let i = 0; i < 5; i++) {
      await client
        .visit('session.store')
        .withCsrfToken()
        .form({ email: 'brute@example.com', password: 'wrongpassword' })
        .redirects(0)
    }
    const throttled = await client
      .visit('session.store')
      .withCsrfToken()
      .form({ email: 'brute@example.com', password: 'wrongpassword' })
      .redirects(0)
    throttled.assertStatus(429)
  })

  test('refuses to queue a live batch when all monthly checkboxes are unchecked', async ({
    client,
    db,
  }) => {
    using fake = mail.fake()

    const user = await UserFactory.merge({ email: 'checkbox@example.com' }).create()
    const profile = await FamilyProfileFactory.merge({
      userId: user.id,
      slug: 'checkbox-self',
      jurisdiction: 'uk',
    }).create()

    const response = await client
      .visit('batch_runs.store')
      .withCsrfToken()
      .loginAs(user)
      .form({
        familyProfileId: profile.id,
        tier: 'core',
        dryRun: 'false',
        requireSelection: 'true',
        limit: 10,
      })
      .redirects(0)

    response.assertStatus(302)
    await db.assertMissing('batch_runs', { family_profile_id: profile.id })
    fake.mails.assertNoneSent()
  })

  test('isolates test SQLite path from deployment ERASER_DB_PATH', ({ assert }) => {
    const testPath = resolveSqliteFilename(
      true,
      '/home/forge/shared/data-broker-removal-tool/prod.sqlite3',
      'test.sqlite3'
    )
    assert.isTrue(testPath.endsWith('test.sqlite3'))
    assert.notInclude(testPath, 'prod.sqlite3')
  })

  test('claims queued batches atomically and preserves original due date on follow-up', async ({
    assert,
    db,
  }) => {
    using fake = mail.fake()

    const user = await UserFactory.merge({ email: 'atomic@example.com' }).create()
    const profile = await FamilyProfileFactory.merge({
      userId: user.id,
      slug: 'atomic-self',
      jurisdiction: 'uk',
    }).create()
    const broker = await BrokerFactory.merge({
      slug: 'atomic-broker-uk',
      name: 'Atomic Broker UK',
      privacyEmail: 'privacy@atomic.example',
      recheckDays: 60,
    }).create()

    const planner = new ErasurePlannerService(new GdprTemplateService(), new DeadlineService())
    const t0 = DateTime.utc(2026, 1, 15, 10, 0)
    const queued = await planner.queueBatch({
      profile,
      tier: 'core',
      dryRun: false,
      limit: 5,
      selectedBrokerIds: [broker.id],
      now: t0,
    })

    const first = await planner.processQueuedBatch(queued, t0)
    const second = await planner.processQueuedBatch(queued, t0)
    assert.isNotNull(first)
    assert.isNull(second)
    fake.mails.assertSentCount(GdprErasureNotification, 1)

    const brokerCase = await BrokerCase.findByOrFail('broker_id', broker.id)
    const originalDueIso = brokerCase.dueAt?.toISODate()

    // Trigger genuine overdue follow-up after 40 days — original dueAt must NOT be overwritten
    const t1 = t0.plus({ days: 40 })
    const followupBatch = await planner.queueBatch({
      profile,
      tier: 'core',
      dryRun: false,
      limit: 5,
      selectedBrokerIds: [broker.id],
      now: t1,
    })
    await planner.processQueuedBatch(followupBatch, t1)

    await db.assertHas('broker_cases', {
      id: brokerCase.id,
      reminder_count: 1,
    })
    await brokerCase.refresh()
    assert.equal(brokerCase.dueAt?.toISODate(), originalDueIso)
  })

  test('extracts HTML verification links, ignores delivery delays, and does not self-trigger on our own GDPR text', async ({
    assert,
  }) => {
    const parser = new ReplyParserService()
    const html =
      '<a href="https://broker.example/privacy-policy">Privacy Policy</a><a href="https://broker.example/continue?token=abc">Continue</a>'
    const links = parser.extractLinksFromHtml(html)
    const chosen = parser.extractVerificationUrl('Click Continue to verify your identity.', links)
    assert.equal(chosen, 'https://broker.example/continue?token=abc')

    assert.isFalse(
      parser.isBounceMessage({
        sender: 'mailer-daemon@mx.example',
        subject: 'Delivery Status Notification (Delay)',
        body: 'Delivery is delayed. The server will keep trying.',
      })
    )

    // Real outbound GDPR template quoted inside HTML <blockquote> must NOT self-trigger awaiting_verification
    const user = await UserFactory.create()
    const profile = await FamilyProfileFactory.merge({ userId: user.id }).create()
    const broker = await BrokerFactory.create()
    const outbound = new GdprTemplateService().buildInitialRequest(
      profile,
      broker,
      'BE-20260115-TEST-1'
    )
    const htmlAutoAck = `<html><head><style>.sig{color:red}</style></head><body><p>Thank you, we received your ticket.</p><blockquote>${outbound.body}</blockquote></body></html>`
    const plain = parser.htmlToText(htmlAutoAck)
    assert.notInclude(plain, '.sig{color:red}')
    assert.isNull(
      parser.classifyReply({
        sender: 'support@broker.example',
        subject: `Re: ${outbound.subject}`,
        body: plain,
      })
    )
  })

  test('auto-generates unique slugs when creating family profiles without a manual slug', async ({
    client,
    assert,
  }) => {
    const user = await UserFactory.merge({ email: 'slug.tester@example.com' }).create()

    const first = await client
      .visit('family_profiles.store')
      .withCsrfToken()
      .loginAs(user)
      .form({
        fullName: "Mary O'Brien",
        emailsText: 'mary1@example.com',
        jurisdiction: 'both',
      })
      .redirects(0)
    first.assertStatus(302)
    assert.equal(first.header('location'), '/monthly?profile=mary-obrien')

    const second = await client
      .visit('family_profiles.store')
      .withCsrfToken()
      .loginAs(user)
      .form({
        fullName: "Mary O'Brien",
        emailsText: 'mary2@example.com',
        jurisdiction: 'both',
      })
      .redirects(0)
    second.assertStatus(302)
    assert.equal(second.header('location'), '/monthly?profile=mary-obrien-2')
  })

  test('escapes HTML in flash notices, accepts blank optional case notes, and paginates brokers', async ({
    client,
    assert,
  }) => {
    const user = await UserFactory.merge({ email: 'audit.tester@example.com' }).create()

    const created = await client
      .visit('family_profiles.store')
      .withCsrfToken()
      .loginAs(user)
      .form({
        fullName: 'Alex <script>alert(1)</script>',
        emailsText: 'alex.xss@example.com',
        jurisdiction: 'uk',
      })
      .redirects(1)
    created.assertStatus(200)
    assert.include(created.text(), 'Added Alex &lt;script&gt;alert(1)&lt;/script&gt;')
    assert.notInclude(created.text(), '<script>alert(1)</script>')

    const profile = await FamilyProfile.findByOrFail('user_id', user.id)
    const broker = await BrokerFactory.merge({
      slug: 'notes-broker-uk',
      name: 'Notes Broker UK',
      category: 'adtech_broker',
      method: 'web_form',
      privacyEmail: '',
      optOutUrl: 'https://notes-broker.example/optout',
    }).create()

    // Blank optional notes must NOT fail validation (bodyparser converts '' to null)
    const updateCase = await client
      .visit('broker_cases.store')
      .withCsrfToken()
      .loginAs(user)
      .form({
        familyProfileId: profile.id,
        brokerId: broker.id,
        status: 'sent',
        notes: '',
      })
      .redirects(0)
    updateCase.assertStatus(302)

    const detail = await client
      .visit('brokers.show', { id: broker.id })
      .qs({ profile: profile.slug })
      .loginAs(user)
    detail.assertStatus(200)
    assert.include(detail.text(), 'Compliance Log (1)')

    const byCategory = await client
      .visit('brokers.index')
      .qs({ profile: profile.slug, q: 'adtech' })
      .loginAs(user)
    byCategory.assertStatus(200)
    assert.include(byCategory.text(), 'Notes Broker UK')
    assert.include(byCategory.text(), 'Showing 1–1 of 1 broker(s)')
  })

  test('keeps method-spoofed redirects clean, preserves back() query params, and blocks duplicate queued batches', async ({
    client,
    assert,
    db,
  }) => {
    const user = await UserFactory.merge({ email: 'seam.tester@example.com' }).create()
    const profile = await FamilyProfileFactory.merge({
      userId: user.id,
      slug: 'seam-member',
      jurisdiction: 'uk',
    }).create()
    const broker = await BrokerFactory.merge({
      slug: 'seam-broker-uk',
      name: 'Seam Broker UK',
      privacyEmail: 'privacy@seam-broker.example',
    }).create()

    // 1. Method-spoofed PUT must NOT leak _method=PUT onto the redirect URL
    const updateRes = await client
      .visit('family_profiles.update', { id: profile.id })
      .withCsrfToken()
      .loginAs(user)
      .form({
        fullName: 'Seam Member Updated',
        emailsText: 'seam@example.com',
        jurisdiction: 'uk',
      })
      .redirects(0)
    updateRes.assertStatus(302)
    assert.equal(updateRes.header('location'), '/brokers?profile=seam-member')

    // 2. back() preserves Referer query string (profile & page)
    const caseRes = await client
      .visit('broker_cases.store')
      .withCsrfToken()
      .loginAs(user)
      .header('referer', '/brokers?profile=seam-member&page=2')
      .form({
        familyProfileId: profile.id,
        brokerId: broker.id,
        status: 'sent',
      })
      .redirects(0)
    caseRes.assertStatus(302)
    assert.equal(caseRes.header('location'), '/brokers?profile=seam-member&page=2')

    // 3. Double-queueing a live batch while one is already queued creates only 1 batch (DB partial unique index)
    const firstQueue = await client
      .visit('batch_runs.store')
      .withCsrfToken()
      .loginAs(user)
      .form({
        'familyProfileId': profile.id,
        'tier': 'core',
        'dryRun': 'false',
        'requireSelection': 'true',
        'limit': 5,
        'brokerIds[]': [broker.id],
      })
      .redirects(0)
    firstQueue.assertStatus(302)

    const secondQueue = await client
      .visit('batch_runs.store')
      .withCsrfToken()
      .loginAs(user)
      .form({
        'familyProfileId': profile.id,
        'tier': 'core',
        'dryRun': 'false',
        'requireSelection': 'true',
        'limit': 5,
        'brokerIds[]': [broker.id],
      })
      .redirects(0)
    secondQueue.assertStatus(302)

    await db.assertCount('batch_runs', 1)

    // 4. Method-spoofed DELETE must NOT leak _method=DELETE onto /family-profiles
    const deleteRes = await client
      .visit('family_profiles.destroy', { id: profile.id })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    deleteRes.assertStatus(302)
    assert.equal(deleteRes.header('location'), '/family-profiles')
  })

  test('detects wrapped Resend/Nodemailer fatal errors, matches Resend bare-UUID messageIds, preserves verify links, and recovers paused brokers', async ({
    client,
    assert,
    db,
  }) => {
    // 1. Wrapped Resend E_MAIL_TRANSPORT_ERROR with HTTP 401/429 cause & Nodemailer EAUTH
    const resend401 = Object.assign(
      new Error('Unable to send email using the resend transport', {
        cause: Object.assign(new Error('Request failed'), { response: { status: 401 } }),
      }),
      { code: 'E_MAIL_TRANSPORT_ERROR' }
    )
    assert.isTrue(isFatalTransportConfigError(resend401))

    const smtpEauth = Object.assign(new Error('Invalid login'), { code: 'EAUTH' })
    assert.isTrue(isFatalTransportConfigError(smtpEauth))

    // Sender DMARC policy 550 5.7.1 must NOT count as a hard recipient bounce
    assert.isFalse(isHardRecipientBounce(new Error('550 5.7.1 DMARC policy rejected')))
    assert.isTrue(isHardRecipientBounce(new Error('550 5.1.1 User unknown')))

    // 2. Resend bare-UUID messageId threading, operator scoping, and verificationUrl preservation
    const operatorA = await UserFactory.merge({ email: 'op.a@example.com' }).create()
    const operatorB = await UserFactory.merge({ email: 'op.b@example.com' }).create()
    const profileA = await FamilyProfileFactory.merge({
      userId: operatorA.id,
      slug: 'op-a-self',
    }).create()
    const broker = await BrokerFactory.merge({
      slug: 'resend-thread-broker',
      name: 'Resend Thread Broker',
      bounceCount: 2,
      needsRegistryUpdate: true,
    }).create()

    const brokerCase = await BrokerCase.create({
      familyProfileId: profileA.id,
      brokerId: broker.id,
      status: 'sent',
      reminderCount: 0,
      lastRefId: 'BE-20260115-RESEND-1',
      latestReplySnippet: '',
      verificationUrl: '',
      needsReview: false,
      notes: '',
      sentAt: DateTime.utc(2026, 1, 1),
      dueAt: DateTime.utc(2026, 2, 1),
    })

    await CaseEntryFactory.merge({
      brokerCaseId: brokerCase.id,
      entryType: 'outbound_email',
      refId: 'BE-20260115-RESEND-1',
      messageId: '49a3999c-1234-4567-89ab-cdef01234567',
    }).create()

    const replies = new ImapReplyService(new ReplyParserService())
    // Operator B scoping must NOT match Operator A's case
    const crossTenant = await replies.recordInboundReply({
      messageId: '<cross@broker.example>',
      sender: 'privacy@broker.example',
      subject: 'Your privacy request',
      body: 'Please click to verify your identity: https://broker.example/verify?t=abc',
      inReplyTo: '<49a3999c-1234-4567-89ab-cdef01234567@resend.dev>',
      userId: operatorB.id,
    })
    assert.equal(crossTenant.length, 0)

    // Operator A matches bare Resend UUID via In-Reply-To even without [REF:...] in subject
    const matched = await replies.recordInboundReply({
      messageId: '<verify-resend@broker.example>',
      sender: 'privacy@broker.example',
      subject: 'Your privacy request',
      body: 'Please click to verify your identity: https://broker.example/verify?t=abc',
      inReplyTo: '<49a3999c-1234-4567-89ab-cdef01234567@resend.dev>',
      receivedAt: DateTime.utc(2026, 1, 16, 10, 0),
      userId: operatorA.id,
    })
    assert.equal(matched.length, 1)

    // A newer generic auto-ack must NOT wipe the verificationUrl
    await replies.recordInboundReply({
      messageId: '<auto-ack@broker.example>',
      sender: 'privacy@broker.example',
      subject: 'Re: [REF:BE-20260115-RESEND-1]',
      body: 'Ticket #42 has been logged by our team.',
      receivedAt: DateTime.utc(2026, 1, 16, 10, 5),
      userId: operatorA.id,
    })
    await db.assertHas('broker_cases', {
      id: brokerCase.id,
      verification_url: 'https://broker.example/verify?t=abc',
    })

    // Broker detail page renders verificationUrl AND allows re-enabling paused broker
    const detail = await client
      .visit('brokers.show', { id: broker.id })
      .qs({ profile: profileA.slug })
      .loginAs(operatorA)
    detail.assertStatus(200)
    assert.include(detail.text(), 'https://broker.example/verify?t=abc')
    assert.include(detail.text(), 'Address Verified')

    const resetRes = await client
      .visit('brokers.update', { id: broker.id })
      .withCsrfToken()
      .loginAs(operatorA)
      .form({ resetBounce: 'true' })
      .redirects(0)
    resetRes.assertStatus(302)
    await db.assertHas('brokers', { id: broker.id, bounce_count: 0, needs_registry_update: 0 })

    // Re-marking a previously resolved case with an old past dueAt as 'sent' must compute a fresh future dueAt
    brokerCase.status = 'confirmed_removed'
    brokerCase.dueAt = DateTime.utc(2026, 2, 1)
    await brokerCase.save()

    const resubmit = await client
      .visit('broker_cases.store')
      .withCsrfToken()
      .loginAs(operatorA)
      .form({
        familyProfileId: profileA.id,
        brokerId: broker.id,
        status: 'sent',
      })
      .redirects(0)
    resubmit.assertStatus(302)
    await brokerCase.refresh()
    assert.equal(brokerCase.effectiveStatus(DateTime.utc()), 'sent')
  })
})
