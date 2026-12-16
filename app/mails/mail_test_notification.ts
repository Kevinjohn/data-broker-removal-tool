import { BaseMail } from '@adonisjs/mail'

/** Diagnostic email sent to the operator to verify outbound mail configuration works. */
export default class MailTestNotification extends BaseMail {
  #recipient: string

  constructor(recipient: string) {
    super()
    this.#recipient = recipient
  }

  prepare() {
    this.message
      .to(this.#recipient)
      .subject('Data Broker Removal Tool — Outbound Mail Test')
      .text(
        'Your outbound mail configuration is working. You are ready to queue GDPR erasure requests.\n'
      )
  }
}
