import env from '#start/env'

/** Configuration for optional IMAP reply scanning and outbound sending guardrails. */
const eraserConfig = {
  imap: {
    host: env.get('ERASER_IMAP_HOST') ?? '',
    port: env.get('ERASER_IMAP_PORT') ?? 993,
    username: env.get('ERASER_IMAP_USERNAME') ?? '',
    password: env.get('ERASER_IMAP_PASSWORD')?.release() ?? '',
    mailbox: env.get('ERASER_IMAP_MAILBOX') ?? 'INBOX',
  },
  sending: {
    maxBatchSize: env.get('ERASER_MAX_BATCH_SIZE') ?? 15,
    minDelayMs: env.get('ERASER_MIN_DELAY_MS') ?? 8000,
    maxDelayMs: env.get('ERASER_MAX_DELAY_MS') ?? 18000,
  },
  embeddedWorker: env.get('ERASER_EMBEDDED_WORKER') ?? false,
}

export default eraserConfig
