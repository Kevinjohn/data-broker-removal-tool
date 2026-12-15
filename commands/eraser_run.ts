import Broker from '#models/broker'
import FamilyProfile from '#models/family_profile'
import User from '#models/user'
import { type BatchRunLine, ErasurePlannerService } from '#services/erasure_planner_service'
import { inject } from '@adonisjs/core'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/** Runs a dry-run or live monthly GDPR erasure batch for one operator's family profile(s). */
export default class EraserRun extends BaseCommand {
  static commandName = 'eraser:run'
  static description = 'Run the monthly GDPR erasure batch for an operator family profile'
  static options: CommandOptions = { startApp: true }

  @flags.string({ description: 'Operator email address (required to scope profile slugs safely)' })
  declare operator?: string

  @flags.string({ description: 'Run only for the family profile with this slug' })
  declare profile?: string

  @flags.string({ description: 'Broker tier to target: core, extended, or all', default: 'core' })
  declare tier: string

  @flags.number({ description: 'Maximum emails per profile (1-25)', default: 10 })
  declare limit: number

  @flags.boolean({ description: 'Actually transmit emails (default is dry-run)' })
  declare send: boolean

  @inject()
  async run(planner: ErasurePlannerService) {
    if (this.tier !== 'core' && this.tier !== 'extended' && this.tier !== 'all') {
      this.logger.error(`Invalid --tier "${this.tier}". Expected core, extended, or all.`)
      this.exitCode = 1
      return
    }

    if (this.limit < 1 || this.limit > 25) {
      this.logger.error('--limit must be between 1 and 25.')
      this.exitCode = 1
      return
    }

    if (!this.operator || !this.operator.trim()) {
      this.logger.error('--operator=<email> is required so profiles are strictly scoped.')
      this.exitCode = 1
      return
    }

    const user = await User.findBy('email', this.operator.trim().toLowerCase())
    if (!user) {
      this.logger.error(`Operator "${this.operator}" not found.`)
      this.exitCode = 1
      return
    }

    const query = FamilyProfile.query().where('user_id', user.id).orderBy('id', 'asc')
    if (this.profile) {
      query.where('slug', this.profile)
    }

    const profiles = await query
    if (profiles.length === 0) {
      this.logger.warning('No matching family profiles found.')
      return
    }

    const brokerQuery = Broker.query()
      .where('is_active', true)
      .where('needs_registry_update', false)
      .orderBy('id', 'asc')
    if (this.tier !== 'all') {
      brokerQuery.where('tier', this.tier)
    }
    const eligibleBrokers = await brokerQuery

    let failedCount = 0
    for (const profile of profiles) {
      this.logger.info(
        `[${profile.slug}] Running ${this.send ? 'LIVE' : 'DRY-RUN'} batch (tier=${this.tier}, limit=${this.limit})`
      )

      let lines: BatchRunLine[] = []
      if (!this.send) {
        lines = await planner.runBatch({
          profile,
          tier: this.tier,
          dryRun: true,
          limit: this.limit,
        })
      } else {
        // Route live CLI sends through BatchRun so the DB single-active-batch lock applies across processes.
        const planned = await planner.listPlannedTasks(profile, eligibleBrokers)
        const selectedBrokerIds = planned
          .filter((task) => task.taskKind === 'initial' || task.taskKind === 'followup')
          .slice(0, this.limit)
          .map((task) => task.broker.id)

        if (selectedBrokerIds.length === 0) {
          this.logger.info(`  [${profile.slug}] No due email requests in tier=${this.tier}.`)
          continue
        }

        const batchRun = await planner.queueBatch({
          profile,
          tier: this.tier,
          dryRun: false,
          limit: this.limit,
          selectedBrokerIds,
        })
        const finished = await planner.processQueuedBatch(batchRun)
        if (finished) {
          const parsed: unknown = JSON.parse(finished.summaryJson || '[]')
          lines = Array.isArray(parsed) ? (parsed as BatchRunLine[]) : []
        }
      }

      for (const line of lines) {
        if (line.kind === 'failed') {
          failedCount += 1
          this.logger.error(`  FAILED ${line.brokerSlug} -> ${line.recipient}: ${line.detail}`)
        } else {
          this.logger.info(
            `  ${line.kind.toUpperCase()} ${line.brokerSlug} -> ${line.recipient} [${line.refId}] (disclosed: ${line.disclosedFields.join(', ')})`
          )
        }
      }
    }

    if (failedCount > 0) {
      this.exitCode = 1
    }
  }
}
