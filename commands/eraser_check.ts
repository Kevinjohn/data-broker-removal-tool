import User from '#models/user'
import { ImapReplyService } from '#services/imap_reply_service'
import { inject } from '@adonisjs/core'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/** Scans the configured IMAP mailbox for broker replies, bounces, and urgent verification links. */
export default class EraserCheck extends BaseCommand {
  static commandName = 'eraser:check'
  static description = 'Scan the configured IMAP mailbox for broker replies and bounces'
  static options: CommandOptions = { startApp: true }

  @flags.number({ description: 'Number of days to look back in the mailbox', default: 45 })
  declare days: number

  @flags.string({
    description: 'Operator email to scope matches and alert digests when multiple operators exist',
  })
  declare operator?: string

  @flags.string({
    description: 'Operator email to alert immediately if expiring verification links arrive',
  })
  declare notify?: string

  @inject()
  async run(imapReplies: ImapReplyService) {
    let userId: number | undefined
    if (this.operator && this.operator.trim()) {
      const user = await User.findBy('email', this.operator.trim().toLowerCase())
      if (!user) {
        this.logger.error(`Operator "${this.operator}" not found.`)
        this.exitCode = 1
        return
      }
      userId = user.id
    }

    const { outcomes, failedCount, truncated } = await imapReplies.scanMailbox(this.days, {
      userId,
    })

    if (outcomes.length === 0) {
      this.logger.info(`No new matching broker replies found in the last ${this.days} days.`)
    } else {
      this.logger.success(`Matched ${outcomes.length} new broker reply(ies):`)
      for (const item of outcomes) {
        this.logger.info(
          `  [${item.refId}] ${item.brokerName} (${item.sender}) -> ${item.suggestedStatus ?? 'needs_review'}`
        )
      }
    }

    if (truncated) {
      this.logger.warning(
        'Mailbox had more unseen messages than the per-scan cap; run again to process remaining messages.'
      )
    }

    if (this.notify) {
      const alerted = await imapReplies.sendPendingVerificationDigest(this.notify, userId)
      if (alerted > 0) {
        this.logger.info(
          `Sent urgent verification link digest (${alerted} link(s)) to ${this.notify}.`
        )
      }
    }

    if (failedCount > 0) {
      this.logger.error(
        `${failedCount} inbound message(s) failed to parse or persist. Check server logs.`
      )
      this.exitCode = 1
    }
  }
}
