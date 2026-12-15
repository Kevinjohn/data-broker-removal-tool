import { BaseMail } from '@adonisjs/mail'

/** Options required to send a rendered GDPR erasure email to a data broker. */
export interface GdprErasureMailOptions {
  recipient: string
  subject: string
  body: string
  refId: string
  fromEmail?: string | null
  fromName?: string | null
  replyToEmail?: string | null
}

/** Outbound GDPR Article 17 / 21 erasure email sent to a data broker privacy inbox. */
export default class GdprErasureNotification extends BaseMail {
  #options: GdprErasureMailOptions

  constructor(options: GdprErasureMailOptions) {
    super()
    this.#options = options
  }

  prepare() {
    this.message
      .to(this.#options.recipient)
      .subject(this.#options.subject)
      .header('X-Broker-Eraser-Ref', this.#options.refId)
      .text(this.#options.body)

    if (this.#options.fromEmail) {
      this.message.from(this.#options.fromEmail, this.#options.fromName ?? undefined)
    }

    if (this.#options.replyToEmail) {
      this.message.replyTo(this.#options.replyToEmail)
    }
  }
}
