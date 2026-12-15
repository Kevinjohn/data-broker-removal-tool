import eraserConfig from '#config/eraser'
import BatchRun from '#models/batch_run'
import Broker from '#models/broker'
import BrokerCase from '#models/broker_case'
import FamilyProfile from '#models/family_profile'
import { ErasurePlannerService } from '#services/erasure_planner_service'
import { listBrokersQueryValidator } from '#validators/broker'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'

/** Renders the 3-step "Last Friday of the Month" guided workflow for one family member. */
@inject()
export default class MonthlyWizardController {
  #planner: ErasurePlannerService

  constructor(planner: ErasurePlannerService) {
    this.#planner = planner
  }

  /** Renders triage cards, checkbox-approvable email queue, rechecks, and quick-win web forms. */
  async index({ auth, request, response, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const filters = await request.validateUsing(listBrokersQueryValidator)
    const profiles = await FamilyProfile.query().where('user_id', user.id).orderBy('id', 'asc')

    const activeProfile = filters.profile
      ? (profiles.find((item) => item.slug === filters.profile) ?? null)
      : (profiles[0] ?? null)

    if (filters.profile && !activeProfile) {
      return response.notFound('Requested family profile was not found.')
    }

    const now = DateTime.utc()
    const activeTier = filters.tier === 'extended' ? 'extended' : 'core'
    const maxEmailSuggestion = Math.min(10, Math.max(1, eraserConfig.sending.maxBatchSize))

    const allActiveBrokers = await Broker.query().where('is_active', true).orderBy('id', 'asc')
    const tierBrokers = allActiveBrokers.filter((broker) => broker.tier === activeTier)
    const rottenBrokers = allActiveBrokers.filter((broker) => broker.needsRegistryUpdate)

    const casesByBrokerId = activeProfile
      ? await this.#planner.listCasesByBrokerId(activeProfile.id)
      : new Map<number, BrokerCase>()

    const triageCases = activeProfile
      ? await BrokerCase.query()
          .where('family_profile_id', activeProfile.id)
          .where((query) => {
            query
              .where('needs_review', true)
              .orWhere('status', 'delivery_unknown')
              .orWhere('status', 'awaiting_verification')
          })
          .preload('broker')
          .orderBy('last_reply_at', 'desc')
      : []

    const plannedTier = activeProfile
      ? await this.#planner.listPlannedTasks(activeProfile, tierBrokers, now, casesByBrokerId)
      : []

    const recommendedEmails = plannedTier
      .filter((task) => task.taskKind === 'initial' || task.taskKind === 'followup')
      .slice(0, maxEmailSuggestion)

    const webFormBrokers = allActiveBrokers.filter(
      (broker) =>
        !broker.needsRegistryUpdate && broker.method === 'web_form' && broker.difficulty !== 'hard'
    )
    const plannedWebForms = activeProfile
      ? await this.#planner.listPlannedTasks(activeProfile, webFormBrokers, now, casesByBrokerId)
      : []

    const quickWinWebForms = plannedWebForms
      .filter(
        (task) =>
          task.taskKind === 'manual_web_form' &&
          task.broker.supportsWebForm &&
          task.broker.difficulty !== 'hard'
      )
      .slice(0, 2)

    const allPlannedForRecheck = activeProfile
      ? await this.#planner.listPlannedTasks(activeProfile, allActiveBrokers, now, casesByBrokerId)
      : []
    const recheckTasks = allPlannedForRecheck
      .filter((task) => task.taskKind === 'review_recheck')
      .slice(0, 10)

    const queuedBatches = activeProfile
      ? await BatchRun.query()
          .where('family_profile_id', activeProfile.id)
          .whereIn('status', ['queued', 'running'])
          .orderBy('id', 'desc')
      : []

    const latestLiveBatch = activeProfile
      ? await BatchRun.query()
          .where('family_profile_id', activeProfile.id)
          .where('dry_run', false)
          .orderBy('id', 'desc')
          .first()
      : null
    const latestFailedBatch = latestLiveBatch?.status === 'failed' ? latestLiveBatch : null

    const imapConfigured = Boolean(
      eraserConfig.imap.host && eraserConfig.imap.username && eraserConfig.imap.password
    )

    const profileIds = profiles.map((item) => item.id)
    const pendingReviewCases =
      profileIds.length > 0
        ? await BrokerCase.query()
            .whereIn('family_profile_id', profileIds)
            .where((query) => {
              query
                .where('needs_review', true)
                .orWhere('status', 'delivery_unknown')
                .orWhere('status', 'awaiting_verification')
            })
            .select('family_profile_id')
        : []
    const activeRuns =
      profileIds.length > 0
        ? await BatchRun.query()
            .whereIn('family_profile_id', profileIds)
            .whereIn('status', ['queued', 'running'])
            .select('family_profile_id')
        : []

    const reviewCounts = new Map<number, number>()
    for (const row of pendingReviewCases) {
      reviewCounts.set(row.familyProfileId, (reviewCounts.get(row.familyProfileId) ?? 0) + 1)
    }
    const activeRunCounts = new Map<number, number>()
    for (const row of activeRuns) {
      activeRunCounts.set(row.familyProfileId, (activeRunCounts.get(row.familyProfileId) ?? 0) + 1)
    }

    const householdSummaries = profiles.map((item) => ({
      id: item.id,
      slug: item.slug,
      fullName: item.fullName,
      triageCount: reviewCounts.get(item.id) ?? 0,
      queuedCount: activeRunCounts.get(item.id) ?? 0,
    }))

    return view.render('pages/monthly/index', {
      profiles,
      householdSummaries,
      activeProfile,
      activeTier,
      maxEmailSuggestion,
      rottenBrokers,
      triageCases,
      recheckTasks,
      recommendedEmails,
      quickWinWebForms,
      queuedBatches,
      latestFailedBatch,
      imapConfigured,
    })
  }
}
