import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  // Node
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string(),

  // App
  APP_NAME: Env.schema.string.optional(),
  APP_KEY: Env.schema.secret(),
  APP_URL: Env.schema.string({ format: 'url', tld: false }),

  // Session
  SESSION_DRIVER: Env.schema.enum(['cookie', 'memory'] as const),

  // Database (set ERASER_DB_PATH in production to a persistent path outside build/)
  DB_DATABASE: Env.schema.string(),
  ERASER_DB_PATH: Env.schema.string.optional(),

  // Mail (use 'resend' over HTTPS on DigitalOcean droplets where SMTP ports are blocked)
  MAIL_MAILER: Env.schema.enum(['smtp', 'resend'] as const),
  MAIL_FROM_NAME: Env.schema.string(),
  MAIL_FROM_ADDRESS: Env.schema.string(),
  SMTP_HOST: Env.schema.string.optional(),
  SMTP_PORT: Env.schema.number.optional(),
  SMTP_USERNAME: Env.schema.string.optional(),
  SMTP_PASSWORD: Env.schema.secret.optional(),
  RESEND_API_KEY: Env.schema.secret.optional(),

  // Optional IMAP reply scanner
  ERASER_IMAP_HOST: Env.schema.string.optional(),
  ERASER_IMAP_PORT: Env.schema.number.optional(),
  ERASER_IMAP_USERNAME: Env.schema.string.optional(),
  ERASER_IMAP_PASSWORD: Env.schema.secret.optional(),
  ERASER_IMAP_MAILBOX: Env.schema.string.optional(),

  // Outbound sending guardrails
  ERASER_MAX_BATCH_SIZE: Env.schema.number.optional(),
  ERASER_MIN_DELAY_MS: Env.schema.number.optional(),
  ERASER_MAX_DELAY_MS: Env.schema.number.optional(),
  ERASER_EMBEDDED_WORKER: Env.schema.boolean.optional(),

  /*
  |----------------------------------------------------------
  | Variables for configuring the limiter package
  |----------------------------------------------------------
  */
  LIMITER_STORE: Env.schema.enum(['database', 'memory'] as const),
})
