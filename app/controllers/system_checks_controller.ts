import eraserConfig from '#config/eraser'
import MailTestNotification from '#mails/mail_test_notification'
import BatchRun from '#models/batch_run'
import Broker from '#models/broker'
import FamilyProfile from '#models/family_profile'
import { ImapReplyService } from '#services/imap_reply_service'
import { systemCheckActionValidator } from '#validators/system_check'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import mail from '@adonisjs/mail/services/main'

/** Renders the Setup & System Check dashboard and runs outbound mail / IMAP diagnostics. */
@inject()
export default class SystemChecksController {
  #imap: ImapReplyService

  constructor(imap: ImapReplyService) {
    this.#imap = imap
  }

  /** Renders live readiness checks for database, broker registry, mailer, IMAP, and worker. */
  async index({ auth, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const activeBrokers = await Broker.query().where('is_active', true).count('* as total')
    const profileCount = await FamilyProfile.query().where('user_id', user.id).count('* as total')
    const queuedCount = await BatchRun.query()
      .where('status', 'queued')
      .whereHas('familyProfile', (query) => {
        query.where('user_id', user.id)
      })
      .count('* as total')

    const checks = {
      activeBrokers: Number(activeBrokers[0]?.$extras.total ?? 0),
      familyProfiles: Number(profileCount[0]?.$extras.total ?? 0),
      queuedBatches: Number(queuedCount[0]?.$extras.total ?? 0),
      imapConfigured: Boolean(
        eraserConfig.imap.host && eraserConfig.imap.username && eraserConfig.imap.password
      ),
      embeddedWorker: eraserConfig.embeddedWorker,
      operatorEmail: user.email,
    }

    return view.render('pages/setup/index', { checks })
  }

  /** Executes a diagnostic test email or read-only IMAP connection check from the UI. */
  async store({ auth, logger, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const { action } = await request.validateUsing(systemCheckActionValidator)

    if (action === 'test_mail') {
      try {
        await mail.send(new MailTestNotification(user.email))
        session.flash('notice', `Sent a test email to ${user.email}. Check your inbox!`)
      } catch (err) {
        logger.error({ err }, 'Diagnostic test email failed')
        session.flash(
          'error',
          'Could not send the test email. Check MAIL_MAILER, RESEND_API_KEY / SMTP settings, and MAIL_FROM_ADDRESS in .env.'
        )
      }
      return response.redirect().toRoute('system_checks.index')
    }

    try {
      const status = await this.#imap.testConnection()
      session.flash(
        'notice',
        `IMAP connection succeeded! Mailbox "${status.mailbox}" is reachable (${status.messages} message(s)).`
      )
    } catch (err) {
      logger.error({ err }, 'Diagnostic IMAP connection check failed')
      session.flash(
        'error',
        'Could not connect to the IMAP mailbox. Check ERASER_IMAP_HOST, ERASER_IMAP_PORT, ERASER_IMAP_USERNAME, and ERASER_IMAP_PASSWORD.'
      )
    }
    return response.redirect().toRoute('system_checks.index')
  }
}
