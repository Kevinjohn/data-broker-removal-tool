import { createHash } from 'node:crypto'
import eraserConfig from '#config/eraser'
import ImapConfigurationException from '#exceptions/imap_configuration_exception'
import VerificationAlertNotification from '#mails/verification_alert_notification'
import BrokerCase from '#models/broker_case'
import CaseEntry from '#models/case_entry'
import ProcessedMessage from '#models/processed_message'
import { ReplyParserService } from '#services/reply_parser_service'
import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { DateTime } from 'luxon'

/** Structured inbound email payload from the dedicated privacy mailbox. */
export interface InboundEmailInput {
  messageId: string
  sender: string
  subject: string
  body: string
  htmlLinks?: string[]
  receivedAt?: DateTime
  hasDateHeader?: boolean
  inReplyTo?: string
  references?: string
  userId?: number
}

/** Result of storing an advisory inbound reply against a BrokerCase. */
export interface MatchedReplyOutcome {
  brokerCaseId: number
  caseEntryId: number
  brokerName: string
  refId: string
  sender: string
  subject: string
  suggestedStatus: string | null
  verificationUrl: string
}

/** Result of scanning the configured IMAP mailbox, surfacing any per-message errors. */
export interface MailboxScanResult {
  outcomes: MatchedReplyOutcome[]
  failedCount: number
  truncated: boolean
}

interface MatchedCaseRef {
  brokerCaseId: number
  matchedRefId: string
}

const DEFAULT_MAX_SCAN_MESSAGES = 200

function isUniqueConstraintError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '')
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(message)
}

/** Scans an optional IMAP mailbox, appends immutable CaseEntries, and flags cases for review. */
@inject()
export class ImapReplyService {
  #parser: ReplyParserService

  constructor(parser: ReplyParserService) {
    this.#parser = parser
  }

  /**
   * Matches an inbound reply against historical CaseEntry refs or Message-IDs (including Resend
   * bare UUIDs) and updates the single authoritative BrokerCase inside one transaction.
   */
  async recordInboundReply(input: InboundEmailInput): Promise<MatchedReplyOutcome[]> {
    const dedupKey = this.#buildDedupKey(input)
    const matchedCases = await this.#resolveMatchingCases(input)
    if (matchedCases.length === 0) {
      return []
    }

    const unquoted = this.#parser.stripQuotedReply(input.body)
    const snippet = (unquoted || input.body).replace(/\s+/g, ' ').trim().slice(0, 280)
    const suggested = this.#parser.classifyReply({
      sender: input.sender,
      subject: input.subject,
      body: input.body,
    })
    const verificationUrl =
      suggested === 'awaiting_verification'
        ? this.#parser.extractVerificationUrl(input.body, input.htmlLinks ?? [])
        : ''
    const receivedAt = input.receivedAt ?? DateTime.utc()
    const outcomes: MatchedReplyOutcome[] = []

    try {
      await db.transaction(async (trx) => {
        // Claim the unique message ID FIRST inside the transaction to prevent concurrent duplicates.
        await ProcessedMessage.create(
          {
            messageId: dedupKey,
            matchedRef: matchedCases[0].matchedRefId,
            processedAt: DateTime.utc(),
          },
          { client: trx }
        )

        for (const match of matchedCases) {
          const brokerCase = await BrokerCase.query({ client: trx })
            .where('id', match.brokerCaseId)
            .preload('broker')
            .first()
          if (!brokerCase) {
            continue
          }

          const createdEntry = await CaseEntry.create(
            {
              brokerCaseId: brokerCase.id,
              entryType: suggested === 'bounced' ? 'bounce' : 'inbound_reply',
              refId: match.matchedRefId || brokerCase.lastRefId,
              messageId: dedupKey,
              channel: 'email',
              recipientOrSender: input.sender,
              subject: input.subject,
              bodySnippet: snippet,
              disclosedFieldsJson: '[]',
              suggestedStatus: suggested,
              verificationUrl,
              occurredAt: receivedAt,
              reviewedAt: null,
              alertedAt: null,
            },
            { client: trx }
          )

          brokerCase.useTransaction(trx)
          const isNewerThanLatest = !brokerCase.lastReplyAt || receivedAt >= brokerCase.lastReplyAt
          if (isNewerThanLatest) {
            brokerCase.lastReplyAt = receivedAt
            brokerCase.latestReplySnippet = `From ${input.sender}: ${snippet}`
            // Never let a newer generic auto-acknowledgement wipe an active verification link.
            if (suggested !== null || !brokerCase.verificationUrl) {
              brokerCase.suggestedStatus = suggested
            }
            if (verificationUrl) {
              brokerCase.verificationUrl = verificationUrl
            }
          }
          // Inbound classifications (including bounces) stay advisory until operator review.
          brokerCase.needsReview = true
          await brokerCase.save()

          outcomes.push({
            brokerCaseId: brokerCase.id,
            caseEntryId: createdEntry.id,
            brokerName: brokerCase.broker.name,
            refId: match.matchedRefId || brokerCase.lastRefId,
            sender: input.sender,
            subject: input.subject,
            suggestedStatus: suggested,
            verificationUrl,
          })
        }
      })
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return []
      }
      throw err
    }

    return outcomes
  }

  /**
   * Sends a durable verification-link digest for un-alerted entries (scoped by operator when provided)
   * and stamps `alerted_at` only AFTER mail delivery succeeds so transient mail errors never drop alerts.
   */
  async sendPendingVerificationDigest(operatorEmail: string, userId?: number): Promise<number> {
    const query = CaseEntry.query()
      .whereNull('alerted_at')
      .whereNot('verification_url', '')
      .whereHas('brokerCase', (caseQuery) => {
        if (userId !== undefined) {
          caseQuery.whereHas('familyProfile', (profileQuery) => {
            profileQuery.where('user_id', userId)
          })
        }
      })
      .preload('brokerCase', (caseQuery) => {
        caseQuery.preload('broker')
      })
      .orderBy('id', 'asc')
      .limit(50)

    const pending = await query
    if (pending.length === 0) {
      return 0
    }

    await mail.send(
      new VerificationAlertNotification(
        operatorEmail,
        pending.map((entry) => ({
          brokerName: entry.brokerCase.broker.name,
          refId: entry.refId,
          verificationUrl: entry.verificationUrl,
          sender: entry.recipientOrSender,
        }))
      )
    )

    const nowFormatted = DateTime.utc().toFormat('yyyy-LL-dd HH:mm:ss')
    await CaseEntry.query()
      .whereIn(
        'id',
        pending.map((entry) => entry.id)
      )
      .update({ alerted_at: nowFormatted })

    return pending.length
  }

  /** Read-only connectivity check for the /setup System Check UI (never mutates cases). */
  async testConnection(): Promise<{ mailbox: string; messages: number }> {
    const { host, port, username, password, mailbox } = eraserConfig.imap
    if (!host || !username || !password) {
      throw new ImapConfigurationException()
    }

    const client = this.#createClient({ host, port, username, password })
    await client.connect()
    try {
      const status = await client.status(mailbox, { messages: true })
      return { mailbox, messages: status ? (status.messages ?? 0) : 0 }
    } finally {
      await client.logout().catch((err) => {
        logger.warn({ err }, 'IMAP logout failed after connection check')
      })
    }
  }

  /**
   * Connects to the configured IMAP mailbox, pre-filters already-processed Message-IDs via envelope,
   * bounds total fetched messages, and reports any per-message persistence errors to callers.
   */
  async scanMailbox(
    lookbackDays: number = 45,
    options: { userId?: number; maxMessages?: number } = {}
  ): Promise<MailboxScanResult> {
    const { host, port, username, password, mailbox } = eraserConfig.imap
    if (!host || !username || !password) {
      throw new ImapConfigurationException()
    }

    const maxMessages = Math.max(1, options.maxMessages ?? DEFAULT_MAX_SCAN_MESSAGES)
    const sinceDate = DateTime.utc().minus({ days: lookbackDays }).toJSDate()
    const client = this.#createClient({ host, port, username, password })

    const allOutcomes: MatchedReplyOutcome[] = []
    let failedCount = 0
    let truncated = false

    await client.connect()
    try {
      const lock = await client.getMailboxLock(mailbox)
      try {
        const candidateUids: number[] = []
        const seenMessageIds = new Set<string>()
        const existingProcessed = await ProcessedMessage.query().select('message_id')
        for (const row of existingProcessed) {
          seenMessageIds.add(row.messageId)
        }

        for await (const header of client.fetch(
          { since: sinceDate },
          { uid: true, envelope: true }
        )) {
          const envMessageId = header.envelope?.messageId?.trim() ?? ''
          if (envMessageId && seenMessageIds.has(envMessageId)) {
            continue
          }
          candidateUids.push(header.uid)
        }

        if (candidateUids.length > maxMessages) {
          truncated = true
        }
        // Scan most recent unseen messages first when bounded.
        const targetUids = candidateUids.slice(-maxMessages)

        if (targetUids.length > 0) {
          for await (const msg of client.fetch(targetUids, { source: true }, { uid: true })) {
            if (!msg.source) {
              continue
            }
            try {
              const parsed = await simpleParser(msg.source)
              const htmlRaw = typeof parsed.html === 'string' ? parsed.html : ''
              const htmlLinks = htmlRaw ? this.#parser.extractLinksFromHtml(htmlRaw) : []
              const bodyText =
                parsed.text?.trim() || (htmlRaw ? this.#parser.htmlToText(htmlRaw) : '')
              const referencesHeader = Array.isArray(parsed.references)
                ? parsed.references.join(' ')
                : (parsed.references ?? '')
              const hasDateHeader = Boolean(parsed.date)
              const receivedAt = parsed.date
                ? DateTime.fromJSDate(parsed.date).toUTC()
                : DateTime.utc()

              const matched = await this.recordInboundReply({
                messageId: parsed.messageId ?? '',
                sender: parsed.from?.text ?? '',
                subject: parsed.subject ?? '',
                body: bodyText,
                htmlLinks,
                receivedAt,
                hasDateHeader,
                inReplyTo: parsed.inReplyTo ?? '',
                references: referencesHeader,
                userId: options.userId,
              })
              allOutcomes.push(...matched)
            } catch (err) {
              failedCount += 1
              logger.error({ err }, 'Failed to parse or record an inbound IMAP message')
            }
          }
        }
      } finally {
        lock.release()
      }
    } finally {
      await client.logout().catch((err) => {
        logger.warn({ err }, 'IMAP logout failed after mailbox scan')
      })
    }

    return { outcomes: allOutcomes, failedCount, truncated }
  }

  #createClient(config: {
    host: string
    port: number
    username: string
    password: string
  }): ImapFlow {
    const client = new ImapFlow({
      host: config.host,
      port: config.port,
      secure: config.port === 993,
      auth: { user: config.username, pass: config.password },
      logger: false,
    })
    // Prevent unhandled 'error' events on socket drops from terminating the web process.
    client.on('error', (err) => {
      logger.error({ err }, 'IMAP socket error')
    })
    return client
  }

  #buildDedupKey(input: InboundEmailInput): string {
    const cleaned = input.messageId.trim()
    if (cleaned) {
      return cleaned
    }
    // Omit wall-clock fallback timestamps when the inbound email lacked a Date header so dedup stays deterministic.
    const datePart = input.hasDateHeader === false ? '' : (input.receivedAt?.toISO() ?? '')
    const digest = createHash('sha256')
      .update(`${input.sender}\n${input.subject}\n${datePart}\n${input.body.slice(0, 1000)}`)
      .digest('hex')
      .slice(0, 32)
    return `synthetic:${digest}`
  }

  async #resolveMatchingCases(input: InboundEmailInput): Promise<MatchedCaseRef[]> {
    const isBounce = this.#parser.isBounceMessage({
      sender: input.sender,
      subject: input.subject,
      body: input.body,
    })
    const refSearchText = isBounce
      ? `${input.subject}\n${input.body}`
      : `${input.subject}\n${this.#parser.stripQuotedReply(input.body)}`
    const directRefs = this.#parser.extractRefIds(refSearchText)
    const matched = new Map<number, string>()

    const scopeEntryQuery = () => {
      const q = CaseEntry.query().orderBy('id', 'desc')
      if (input.userId !== undefined) {
        q.whereHas('brokerCase', (caseQuery) => {
          caseQuery.whereHas('familyProfile', (profileQuery) => {
            profileQuery.where('user_id', input.userId!)
          })
        })
      }
      return q
    }

    if (directRefs.length > 0) {
      const entries = await scopeEntryQuery().whereIn('ref_id', directRefs)
      for (const entry of entries) {
        if (!matched.has(entry.brokerCaseId)) {
          matched.set(entry.brokerCaseId, entry.refId)
        }
      }
      if (matched.size > 0) {
        return [...matched.entries()].map(([brokerCaseId, matchedRefId]) => ({
          brokerCaseId,
          matchedRefId,
        }))
      }
    }

    const headerPool = `${input.inReplyTo ?? ''} ${input.references ?? ''}`
    const lookupIds = new Set<string>()
    for (const match of headerPool.matchAll(/<([^<>\s]+)@([^<>\s]+)>/g)) {
      lookupIds.add(match[0])
      // Also match bare local-part UUIDs stored by ResendTransport (which strips <> and @domain).
      if (match[1]) {
        lookupIds.add(match[1])
      }
    }

    if (lookupIds.size > 0) {
      const entries = await scopeEntryQuery().whereIn('message_id', [...lookupIds])
      for (const entry of entries) {
        if (!matched.has(entry.brokerCaseId)) {
          matched.set(entry.brokerCaseId, entry.refId)
        }
      }
    }

    return [...matched.entries()].map(([brokerCaseId, matchedRefId]) => ({
      brokerCaseId,
      matchedRefId,
    }))
  }
}
