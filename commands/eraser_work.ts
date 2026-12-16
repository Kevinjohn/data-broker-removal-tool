import { ErasurePlannerService } from '#services/erasure_planner_service'
import { inject } from '@adonisjs/core'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/** Processes queued live GDPR erasure batch runs outside HTTP request timeouts. */
export default class EraserWork extends BaseCommand {
  static commandName = 'eraser:work'
  static description = 'Process queued GDPR erasure batch runs from SQLite'
  static options: CommandOptions = { startApp: true }

  @flags.number({ description: 'Maximum number of queued batches to process', default: 5 })
  declare maxBatches: number

  @inject()
  async run(planner: ErasurePlannerService) {
    const reclaimed = await planner.reclaimStaleRunningBatches()
    if (reclaimed > 0) {
      this.logger.warning(`Marked ${reclaimed} stale running batch(es) as failed.`)
    }

    const limit = Math.max(1, this.maxBatches)
    let processed = 0
    let failed = 0

    for (let i = 0; i < limit; i++) {
      try {
        const batchRun = await planner.processNextQueuedBatch()
        if (!batchRun) {
          break
        }
        processed += 1
        if (batchRun.status === 'failed') {
          failed += 1
          this.logger.error(`Batch #${batchRun.id} finished with status=failed.`)
        } else {
          this.logger.success(`Processed batch #${batchRun.id} (status=${batchRun.status})`)
        }
      } catch (err) {
        failed += 1
        this.logger.error(
          `Queued batch failed: ${err instanceof Error ? err.message : String(err)}`
        )
      }
    }

    if (processed === 0 && failed === 0) {
      this.logger.info('No queued batch runs to process.')
    }

    if (failed > 0) {
      this.exitCode = 1
    }
  }
}
