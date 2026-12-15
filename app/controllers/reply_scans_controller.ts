import ImapConfigurationException from '#exceptions/imap_configuration_exception'
import { ImapReplyService } from '#services/imap_reply_service'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'

/** Triggers an on-demand IMAP inbox scan for broker replies, verification links, and bounces. */
@inject()
export default class ReplyScansController {
  #imap: ImapReplyService

  constructor(imap: ImapReplyService) {
    this.#imap = imap
  }

  /** Scans the configured IMAP mailbox scoped to the signed-in operator and surfaces any failures. */
  async store({ auth, logger, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    try {
      const { outcomes, failedCount, truncated } = await this.#imap.scanMailbox(45, {
        userId: user.id,
      })
      if (failedCount > 0) {
        session.flash(
          'error',
          `IMAP scan matched ${outcomes.length} reply(ies), but ${failedCount} message(s) failed to process. Check server logs.`
        )
      } else {
        const suffix = truncated ? ' More unseen messages remain — run again to scan the rest.' : ''
        session.flash(
          'notice',
          `IMAP scan finished: matched ${outcomes.length} new broker reply(ies).${suffix}`
        )
      }
    } catch (err) {
      if (err instanceof ImapConfigurationException) {
        session.flash('error', err.message)
      } else {
        logger.error({ err }, 'On-demand IMAP reply scan failed')
        session.flash(
          'error',
          'Could not scan the privacy inbox. Verify your IMAP settings on the System Check page.'
        )
      }
    }
    return response.redirect().withQs().back()
  }
}
