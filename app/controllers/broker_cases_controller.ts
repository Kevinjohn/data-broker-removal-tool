import Broker from '#models/broker'
import BrokerCase from '#models/broker_case'
import CaseEntry from '#models/case_entry'
import FamilyProfile from '#models/family_profile'
import { DeadlineService } from '#services/deadline_service'
import { ErasurePlannerService } from '#services/erasure_planner_service'
import { updateBrokerCaseValidator } from '#validators/broker_case'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

/** Records manual case status updates, web-form submissions, and reply triage confirmations. */
@inject()
export default class BrokerCasesController {
  #planner: ErasurePlannerService
  #deadlines: DeadlineService

  constructor(planner: ErasurePlannerService, deadlines: DeadlineService) {
    this.#planner = planner
    this.#deadlines = deadlines
  }

  /** Updates or creates a BrokerCase and appends a status_change CaseEntry atomically. */
  async store({ auth, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(updateBrokerCaseValidator)

    const profile = await FamilyProfile.query()
      .where('id', data.familyProfileId)
      .where('user_id', user.id)
      .firstOrFail()

    const broker = await Broker.findOrFail(data.brokerId)
    const now = DateTime.utc()
    const channel = data.channel ?? (broker.method === 'web_form' ? 'web_form' : 'email')

    await db.transaction(async (trx) => {
      const brokerCase = await BrokerCase.firstOrCreate(
        { familyProfileId: profile.id, brokerId: broker.id },
        {
          familyProfileId: profile.id,
          brokerId: broker.id,
          status: 'not_started',
          reminderCount: 0,
          lastRefId: this.#planner.buildRefId(broker.slug, now),
          latestReplySnippet: '',
          verificationUrl: '',
          needsReview: false,
          notes: '',
        },
        { client: trx }
      )

      brokerCase.useTransaction(trx)
      const previousStatus = brokerCase.status
      const needsFreshSubmissionDates =
        data.status === 'sent' &&
        (previousStatus !== 'sent' ||
          !brokerCase.dueAt ||
          brokerCase.effectiveStatus(now) === 'overdue')

      brokerCase.applyTransition({
        status: data.status,
        recheckDays: broker.recheckDays,
        now,
        sentAt: needsFreshSubmissionDates ? now : undefined,
        dueAt: needsFreshSubmissionDates ? this.#deadlines.computeStatutoryDueDate(now) : undefined,
        notes: data.notes ?? undefined,
        clearReview: true,
      })
      await brokerCase.save()

      await CaseEntry.create(
        {
          brokerCaseId: brokerCase.id,
          entryType:
            channel === 'web_form' && data.status === 'sent'
              ? 'manual_submission'
              : 'status_change',
          refId: brokerCase.lastRefId,
          messageId: '',
          channel,
          recipientOrSender: channel === 'web_form' ? broker.optOutUrl : broker.privacyEmail,
          subject: '',
          bodySnippet: `Confirmed status: ${data.status}${data.notes ? ` (${data.notes})` : ''}`,
          disclosedFieldsJson: '[]',
          suggestedStatus: null,
          verificationUrl: '',
          occurredAt: now,
          reviewedAt: now,
          alertedAt: null,
        },
        { client: trx }
      )

      const nowFormatted = now.toUTC().toFormat('yyyy-LL-dd HH:mm:ss')
      await CaseEntry.query({ client: trx })
        .where('broker_case_id', brokerCase.id)
        .whereNull('reviewed_at')
        .update({ reviewed_at: nowFormatted })
    })

    session.flash('notice', `Updated ${broker.name} to "${data.status}".`)
    return response.redirect().withQs().back()
  }
}
