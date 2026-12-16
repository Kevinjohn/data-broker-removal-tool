import eraserConfig from '#config/eraser'
import AuthorityUnconfirmedException from '#exceptions/authority_unconfirmed_exception'
import BatchInProgressException from '#exceptions/batch_in_progress_exception'
import FamilyProfile from '#models/family_profile'
import { ErasurePlannerService } from '#services/erasure_planner_service'
import { runBatchValidator } from '#validators/batch_run'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'

/** Creates a server-persisted dry-run preview or queues an approved live batch for the worker. */
@inject()
export default class BatchRunsController {
  #planner: ErasurePlannerService

  constructor(planner: ErasurePlannerService) {
    this.#planner = planner
  }

  /** Persists a dry-run or queues an approved live batch without blocking the HTTP request. */
  async store({ auth, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(runBatchValidator)

    const profile = await FamilyProfile.query()
      .where('id', data.familyProfileId)
      .where('user_id', user.id)
      .firstOrFail()

    const selectedBrokerIds = data.brokerIds ?? []
    if (!data.dryRun && (data.requireSelection || selectedBrokerIds.length === 0)) {
      if (selectedBrokerIds.length === 0) {
        session.flash(
          'error',
          'No brokers were selected. Check at least one broker before queueing a live batch.'
        )
        return response.redirect().withQs().back()
      }
    }

    let batchRun
    try {
      batchRun = await this.#planner.queueBatch({
        profile,
        tier: data.tier,
        dryRun: data.dryRun,
        limit:
          selectedBrokerIds.length > 0
            ? Math.min(selectedBrokerIds.length, data.limit)
            : data.limit,
        selectedBrokerIds: selectedBrokerIds.length > 0 ? selectedBrokerIds : undefined,
      })
    } catch (err) {
      if (err instanceof AuthorityUnconfirmedException || err instanceof BatchInProgressException) {
        session.flash('error', err.message)
        return response.redirect().withQs().back()
      }
      throw err
    }

    const workerHint = eraserConfig.embeddedWorker
      ? 'The embedded worker will dispatch it shortly.'
      : 'The scheduled background worker (`node ace eraser:work`) will dispatch it.'

    session.flash(
      'notice',
      data.dryRun
        ? `Dry-run #${batchRun.id} prepared for ${profile.fullName} (tier: ${data.tier}).`
        : `Queued approved batch #${batchRun.id} (${batchRun.limitCount} broker(s)) for ${profile.fullName}. ${workerHint}`
    )
    return response.redirect().withQs().back()
  }
}
