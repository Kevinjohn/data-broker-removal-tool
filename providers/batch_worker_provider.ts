import type { ApplicationService } from '@adonisjs/core/types'

const POLL_INTERVAL_MS = 15_000

/** Optional in-process batch worker for single-container Docker and local development setups. */
export default class BatchWorkerProvider {
  #timer: ReturnType<typeof setInterval> | null = null
  #inFlight: Promise<void> | null = null
  #abortController: AbortController | null = null
  #shuttingDown = false

  constructor(protected app: ApplicationService) {}

  async ready() {
    const embeddedWorker = this.app.config.get<boolean>('eraser.embeddedWorker', false)
    if (!embeddedWorker || this.app.inTest || this.app.getEnvironment() !== 'web') {
      return
    }

    this.#timer = setInterval(() => {
      void this.#tick()
    }, POLL_INTERVAL_MS)
  }

  async shutdown() {
    this.#shuttingDown = true
    if (this.#timer) {
      clearInterval(this.#timer)
      this.#timer = null
    }
    this.#abortController?.abort()
    if (this.#inFlight) {
      await this.#inFlight
    }
  }

  async #tick() {
    if (this.#inFlight || this.#shuttingDown) {
      return
    }
    const controller = new AbortController()
    this.#abortController = controller

    const run = (async () => {
      const [{ ErasurePlannerService }, { default: logger }] = await Promise.all([
        import('#services/erasure_planner_service'),
        import('@adonisjs/core/services/logger'),
      ])
      try {
        const planner = await this.app.container.make(ErasurePlannerService)
        await planner.reclaimStaleRunningBatches()
        await planner.processNextQueuedBatch(undefined, controller.signal)
      } catch (err) {
        // Log background worker failures without crashing the HTTP server process.
        logger.error({ err }, 'Embedded batch worker failed while processing queued batch')
      }
    })()

    this.#inFlight = run
    try {
      await run
    } finally {
      this.#inFlight = null
      if (this.#abortController === controller) {
        this.#abortController = null
      }
    }
  }
}
