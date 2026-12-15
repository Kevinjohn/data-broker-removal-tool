import { BaseMail } from '@adonisjs/mail'

/** Item included in an urgent verification-link alert digest. */
export interface VerificationAlertItem {
  brokerName: string
  refId: string
  verificationUrl: string
  sender: string
}

/** Concise alert sent to the operator when a broker sends a time-sensitive verification link. */
export default class VerificationAlertNotification extends BaseMail {
  #recipient: string
  #items: VerificationAlertItem[]

  constructor(recipient: string, items: VerificationAlertItem[]) {
    super()
    this.#recipient = recipient
    this.#items = items
  }

  prepare() {
    const lines = [
      'Time-sensitive data broker verification link(s) arrived in your privacy mailbox:',
      '',
      ...this.#items.map(
        (item) =>
          `- ${item.brokerName} (${item.refId}) from ${item.sender}:\n  ${item.verificationUrl}`
      ),
      '',
      'Verification links typically expire within 24–72 hours. Review and confirm in your dashboard.',
    ]

    this.message
      .to(this.#recipient)
      .subject(`[Action Needed] ${this.#items.length} data broker verification link(s)`)
      .text(`${lines.join('\n')}\n`)
  }
}
