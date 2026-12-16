import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import eraserConfig from '#config/eraser'
import AuthorityUnconfirmedException from '#exceptions/authority_unconfirmed_exception'
import BatchInProgressException from '#exceptions/batch_in_progress_exception'
import GdprErasureNotification from '#mails/gdpr_erasure_notification'
import BatchRun, { type BatchRunTier } from '#models/batch_run'
import Broker from '#models/broker'
import BrokerCase, { RESOLVED_CASE_STATUSES } from '#models/broker_case'
import CaseEntry from '#models/case_entry'
import type FamilyProfile from '#models/family_profile'
import { DeadlineService } from '#services/deadline_service'
import { GdprTemplateService } from '#services/gdpr_template_service'
import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'

/** A single planned monthly task for a family profile and data broker. */
export interface PlannedTask {
  broker: Broker
  taskKind: 'initial' | 'followup' | 'review_recheck' | 'manual_web_form'
  reason: string
  previousRef: string | null
  previousSentDate: string | null
  previousReminderCount: number
  disclosedFields: string[]
}

/** Options for running or queueing a monthly erasure batch for one family profile. */
export interface RunBatchOptions {
  profile: FamilyProfile
  tier: BatchRunTier
  dryRun: boolean
  limit: number
  selectedBrokerIds?: number[]
  now?: DateTime
  signal?: AbortSignal
  onHeartbeat?: () => Promise<void>
}

/** Summary line produced for each broker in a batch run. */
export interface BatchRunLine {
  brokerSlug: string
  brokerName: string
  recipient: string
  subject: string
  refId: string
  disclosedFields: string[]
  kind: 'would_send' | 'sent' | 'failed'
  detail: string
}

/** Per-profile compliance counts across active brokers. */
export interface ProfileStats {
  totalBrokers: number
  notStarted: number
  sent: number
  manualPending: number
  awaitingVerification: number
  resolved: number
  overdue: number
  bounced: number
  refused: number
  deliveryUnknown: number
}

const MAX_FOLLOWUP_REMINDERS = 1
const ROTTEN_BOUNCE_THRESHOLD = 2
const STALE_RUNNING_MINUTES = 15
const inFlightProfiles = new Set<number>()

function formatSqliteUtc(dt: DateTime): string {
  return dt.toUTC().toFormat('yyyy-LL-dd HH:mm:ss')
}

function isUniqueConstraintError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '')
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(message)
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || (err as { code?: unknown }).code === 'ABORT_ERR')
  )
}

/** Recursively gathers message, code, responseCode, and HTTP status from wrapped transport errors. */
export function collectTransportErrorSignals(err: unknown): {
  combinedText: string
  codes: string[]
  statuses: number[]
} {
  const parts: string[] = []
  const codes: string[] = []
  const statuses: number[] = []
  const seen = new Set<unknown>()
  let current: unknown = err
  let depth = 0

  while (current && depth < 6 && !seen.has(current)) {
    seen.add(current)
    depth += 1

    if (current instanceof Error && current.message) {
      parts.push(current.message)
    } else if (typeof current === 'string') {
      parts.push(current)
      break
    }

    if (typeof current === 'object' && current !== null) {
      const record = current as Record<string, unknown>
      if (typeof record.code === 'string' && record.code) {
        codes.push(record.code)
        parts.push(record.code)
      }
      if (typeof record.responseCode === 'number') {
        statuses.push(record.responseCode)
        parts.push(String(record.responseCode))
      }
      if (typeof record.status === 'number') {
        statuses.push(record.status)
        parts.push(String(record.status))
      }
      if (typeof record.statusCode === 'number') {
        statuses.push(record.statusCode)
        parts.push(String(record.statusCode))
      }
      if (typeof record.response === 'string' && record.response) {
        parts.push(record.response)
      } else if (typeof record.response === 'object' && record.response !== null) {
        const responseObj = record.response as Record<string, unknown>
        if (typeof responseObj.status === 'number') {
          statuses.push(responseObj.status)
          parts.push(String(responseObj.status))
        }
        if (typeof responseObj.statusText === 'string' && responseObj.statusText) {
          parts.push(responseObj.statusText)
        }
      }
      current = record.cause
    } else {
      break
    }
  }

  return { combinedText: parts.join(' | '), codes, statuses }
}

/** Detects permanent recipient-address bounces while excluding sender SPF/DMARC policy rejections. */
export function isHardRecipientBounce(err: unknown): boolean {
  const { combinedText } = collectTransportErrorSignals(err)
  if (
    /\b(5\.7\.1|5\.7\.26)\b|\b(dmarc|spf|dkim)\b|sender policy|not authorized/i.test(combinedText)
  ) {
    return false
  }
  return /\b(551|553|5\.1\.1|5\.1\.2)\b|user unknown|no such user|mailbox unavailable|address rejected|recipient address rejected|does not exist/i.test(
    combinedText
  )
}

/** Detects provider auth, domain-verification, or rate-limit errors across wrapped causes. */
export function isFatalTransportConfigError(err: unknown): boolean {
  const { combinedText, codes, statuses } = collectTransportErrorSignals(err)
  if (statuses.some((status) => status === 401 || status === 403 || status === 429)) {
    return true
  }
  if (codes.some((code) => /^EAUTH$/i.test(code))) {
    return true
  }
  return /\b(401|403|429)\b|eauth|invalid api key|domain is not verified|rate limit|unauthorized|forbidden/i.test(
    combinedText
  )
}

function safeTransportErrorCode(err: unknown): string {
  if (isHardRecipientBounce(err)) {
    return 'Hard recipient bounce (5xx)'
  }
  if (isFatalTransportConfigError(err)) {
    const { statuses } = collectTransportErrorSignals(err)
    const status = statuses.find((s) => s === 401 || s === 403 || s === 429)
    return status
      ? `Mail provider auth/rate-limit error (HTTP ${status})`
      : 'Mail provider auth/rate-limit error'
  }
  const { codes } = collectTransportErrorSignals(err)
  const specificCode = codes.find((c) => c !== 'E_MAIL_TRANSPORT_ERROR') ?? codes[0]
  if (specificCode) {
    return `Transport error (${specificCode})`
  }
  return 'Transient mail transport error'
}

/** Plans fair monthly erasure cycles on BrokerCase records and dispatches GDPR emails safely. */
@inject()
export class ErasurePlannerService {
  #templates: GdprTemplateService
  #deadlines: DeadlineService

  constructor(templates: GdprTemplateService, deadlines: DeadlineService) {
    this.#templates = templates
    this.#deadlines = deadlines
  }

  /** Generates a high-entropy unique tracking reference ID embedded in email subjects. */
  buildRefId(brokerSlug: string, now: DateTime = DateTime.utc()): string {
    const slug = brokerSlug
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10)
    const token = randomBytes(6).toString('hex').toUpperCase()
    return `BE-${now.toFormat('yyyyLLdd')}-${slug}-${token}`
  }

  /** Returns the single BrokerCase per broker for a family profile. */
  async listCasesByBrokerId(familyProfileId: number): Promise<Map<number, BrokerCase>> {
    const rows = await BrokerCase.query().where('family_profile_id', familyProfileId)
    const map = new Map<number, BrokerCase>()
    for (const row of rows) {
      map.set(row.brokerId, row)
    }
    return map
  }

  /** Derives summary compliance statistics without mutating database rows. */
  buildProfileStats(
    brokers: Broker[],
    casesByBrokerId: Map<number, BrokerCase>,
    now: DateTime = DateTime.utc()
  ): ProfileStats {
    const stats: ProfileStats = {
      totalBrokers: brokers.length,
      notStarted: 0,
      sent: 0,
      manualPending: 0,
      awaitingVerification: 0,
      resolved: 0,
      overdue: 0,
      bounced: 0,
      refused: 0,
      deliveryUnknown: 0,
    }

    for (const broker of brokers) {
      const item = casesByBrokerId.get(broker.id)
      if (!item || item.status === 'not_started') {
        stats.notStarted += 1
        continue
      }
      const status = item.effectiveStatus(now)
      if (status === 'sent') stats.sent += 1
      else if (status === 'manual_pending') stats.manualPending += 1
      else if (status === 'delivery_unknown') stats.deliveryUnknown += 1
      else if (status === 'awaiting_verification') stats.awaitingVerification += 1
      else if (RESOLVED_CASE_STATUSES.has(status)) stats.resolved += 1
      else if (status === 'overdue') stats.overdue += 1
      else if (status === 'bounced') stats.bounced += 1
      else if (status === 'refused') stats.refused += 1
    }

    return stats
  }

  /**
   * Computes due tasks fairly: skips brokers flagged `needsRegistryUpdate`, interleaves
   * initial requests with follow-ups (capped at 1 reminder, paused while replies await review),
   * and surfaces due rechecks as review tasks.
   */
  async listPlannedTasks(
    profile: FamilyProfile,
    brokers: Broker[],
    now: DateTime = DateTime.utc(),
    preloadedCases?: Map<number, BrokerCase>
  ): Promise<PlannedTask[]> {
    const casesByBrokerId = preloadedCases ?? (await this.listCasesByBrokerId(profile.id))
    const initialTasks: PlannedTask[] = []
    const followupTasks: PlannedTask[] = []
    const manualTasks: PlannedTask[] = []

    for (const broker of brokers) {
      if (!broker.isActive || broker.needsRegistryUpdate) {
        continue
      }
      const preview = this.#templates.buildInitialRequest(profile, broker, 'PREVIEW')
      const existing = casesByBrokerId.get(broker.id)

      if (!existing || existing.status === 'not_started') {
        if (broker.supportsEmail) {
          initialTasks.push({
            broker,
            taskKind: 'initial',
            reason: 'No erasure request sent yet',
            previousRef: null,
            previousSentDate: null,
            previousReminderCount: 0,
            disclosedFields: preview.disclosedFields,
          })
        } else {
          manualTasks.push({
            broker,
            taskKind: 'manual_web_form',
            reason: 'Web form opt-out required',
            previousRef: null,
            previousSentDate: null,
            previousReminderCount: 0,
            disclosedFields: preview.disclosedFields,
          })
        }
        continue
      }

      const status = existing.effectiveStatus(now)
      if (status === 'overdue' && existing.sentAt !== null && !existing.needsReview) {
        if (broker.supportsEmail && existing.reminderCount < MAX_FOLLOWUP_REMINDERS) {
          followupTasks.push({
            broker,
            taskKind: 'followup',
            reason: `Overdue since ${existing.dueAt?.toISODate() ?? 'unknown'} (1st reminder)`,
            previousRef: existing.lastRefId || null,
            previousSentDate: existing.sentAt.toISODate() ?? null,
            previousReminderCount: existing.reminderCount,
            disclosedFields: preview.disclosedFields,
          })
        } else {
          manualTasks.push({
            broker,
            taskKind: 'manual_web_form',
            reason: 'Overdue after reminder — review for ICO/DPC escalation',
            previousRef: existing.lastRefId || null,
            previousSentDate: existing.sentAt.toISODate() ?? null,
            previousReminderCount: existing.reminderCount,
            disclosedFields: preview.disclosedFields,
          })
        }
      } else if (
        RESOLVED_CASE_STATUSES.has(status) &&
        existing.nextRecheckAt &&
        now >= existing.nextRecheckAt
      ) {
        manualTasks.push({
          broker,
          taskKind: 'review_recheck',
          reason: `Check whether data reappeared (${broker.recheckDays}-day review)`,
          previousRef: existing.lastRefId || null,
          previousSentDate: existing.sentAt?.toISODate() ?? null,
          previousReminderCount: existing.reminderCount,
          disclosedFields: preview.disclosedFields,
        })
      }
    }

    const interleaved: PlannedTask[] = []
    const maxLen = Math.max(initialTasks.length, followupTasks.length)
    for (let i = 0; i < maxLen; i++) {
      if (initialTasks[i]) interleaved.push(initialTasks[i])
      if (followupTasks[i]) interleaved.push(followupTasks[i])
    }

    return [...interleaved, ...manualTasks]
  }

  /** Persists a dry-run or queues an approved live batch with DB-enforced single-active-batch locking. */
  async queueBatch(options: RunBatchOptions): Promise<BatchRun> {
    if (!options.dryRun && !options.profile.canSendLive) {
      throw new AuthorityUnconfirmedException()
    }

    const cap = Math.max(1, Math.min(options.limit, eraserConfig.sending.maxBatchSize))
    const selectedIds = options.selectedBrokerIds ?? []

    if (options.dryRun) {
      const lines = await this.runBatch({ ...options, limit: cap, dryRun: true })
      return BatchRun.create({
        familyProfileId: options.profile.id,
        tier: options.tier,
        status: 'completed',
        dryRun: true,
        limitCount: cap,
        selectedBrokerIdsJson: JSON.stringify(selectedIds),
        summaryJson: JSON.stringify(lines),
        startedAt: DateTime.utc(),
        completedAt: DateTime.utc(),
      })
    }

    try {
      return await BatchRun.create({
        familyProfileId: options.profile.id,
        tier: options.tier,
        status: 'queued',
        dryRun: false,
        limitCount: cap,
        selectedBrokerIdsJson: JSON.stringify(selectedIds),
        summaryJson: '[]',
        startedAt: null,
        completedAt: null,
      })
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new BatchInProgressException()
      }
      throw err
    }
  }

  /** Marks interrupted `running` batches whose heartbeat is older than the threshold as `failed`. */
  async reclaimStaleRunningBatches(
    staleAfterMinutes: number = STALE_RUNNING_MINUTES,
    now: DateTime = DateTime.utc()
  ): Promise<number> {
    const cutoff = formatSqliteUtc(now.minus({ minutes: staleAfterMinutes }))
    const nowFormatted = formatSqliteUtc(now)

    const updated = await BatchRun.query()
      .where('status', 'running')
      .where((query) => {
        query
          .where('updated_at', '<', cutoff)
          .orWhere((nested) => nested.whereNull('updated_at').where('started_at', '<', cutoff))
      })
      .update({
        status: 'failed',
        completed_at: nowFormatted,
        updated_at: nowFormatted,
      })
    return Array.isArray(updated) ? Number(updated[0] ?? 0) : Number(updated)
  }

  /** Atomically claims and processes the oldest queued BatchRun, returning null if none claimable. */
  async processNextQueuedBatch(
    now: DateTime = DateTime.utc(),
    signal?: AbortSignal
  ): Promise<BatchRun | null> {
    const candidate = await BatchRun.query().where('status', 'queued').orderBy('id', 'asc').first()
    if (!candidate) {
      return null
    }
    return this.processQueuedBatch(candidate, now, signal)
  }

  /** Atomically claims and processes one queued live BatchRun inside the background worker. */
  async processQueuedBatch(
    batchRun: BatchRun,
    now: DateTime = DateTime.utc(),
    signal?: AbortSignal
  ): Promise<BatchRun | null> {
    const nowFormatted = formatSqliteUtc(now)
    const claimed = await BatchRun.query()
      .where('id', batchRun.id)
      .where('status', 'queued')
      .update({
        status: 'running',
        started_at: nowFormatted,
        updated_at: nowFormatted,
      })

    const claimedCount = Array.isArray(claimed) ? Number(claimed[0] ?? 0) : Number(claimed)
    if (claimedCount !== 1) {
      return null
    }

    await batchRun.refresh()
    await batchRun.load('familyProfile')
    if (!batchRun.familyProfile) {
      await this.#finalizeBatchRun(batchRun.id, 'failed', [])
      await batchRun.refresh()
      return batchRun
    }

    try {
      const tier: BatchRunTier =
        batchRun.tier === 'extended' || batchRun.tier === 'all' ? batchRun.tier : 'core'
      const parsedIds: unknown = JSON.parse(batchRun.selectedBrokerIdsJson || '[]')
      const selectedBrokerIds = Array.isArray(parsedIds)
        ? parsedIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
        : []

      // Guard against empty persisted selections turning a live batch into an unrestricted send.
      if (!batchRun.dryRun && selectedBrokerIds.length === 0) {
        await this.#finalizeBatchRun(batchRun.id, 'failed', [])
        await batchRun.refresh()
        return batchRun
      }

      const lines = await this.runBatch({
        profile: batchRun.familyProfile,
        tier,
        dryRun: batchRun.dryRun,
        limit: batchRun.limitCount,
        selectedBrokerIds: selectedBrokerIds.length > 0 ? selectedBrokerIds : undefined,
        now,
        signal,
        onHeartbeat: async () => {
          await BatchRun.query()
            .where('id', batchRun.id)
            .where('status', 'running')
            .update({ updated_at: formatSqliteUtc(DateTime.utc()) })
        },
      })

      const sentCount = lines.filter((line) => line.kind === 'sent').length
      const failedCount = lines.filter((line) => line.kind === 'failed').length
      const wasAborted = Boolean(signal?.aborted)
      const finalStatus =
        !batchRun.dryRun && (wasAborted || (failedCount > 0 && sentCount === 0))
          ? 'failed'
          : 'completed'

      await this.#finalizeBatchRun(batchRun.id, finalStatus, lines)
      await batchRun.refresh()
      return batchRun
    } catch (err) {
      const failureLine: BatchRunLine = {
        brokerSlug: 'batch',
        brokerName: 'Batch run',
        recipient: '',
        subject: '',
        refId: '',
        disclosedFields: [],
        kind: 'failed',
        detail: err instanceof Error ? err.message : 'Batch execution failed',
      }
      await this.#finalizeBatchRun(batchRun.id, 'failed', [failureLine])
      await batchRun.refresh()
      throw err
    }
  }

  /** Runs a dry-run preview or live batch, writing CaseEntry + BrokerCase safely around delivery. */
  async runBatch(options: RunBatchOptions): Promise<BatchRunLine[]> {
    if (!options.dryRun) {
      if (!options.profile.canSendLive) {
        throw new AuthorityUnconfirmedException()
      }
      if (inFlightProfiles.has(options.profile.id)) {
        throw new BatchInProgressException()
      }
      inFlightProfiles.add(options.profile.id)
    }

    try {
      return await this.#executeBatch(options)
    } finally {
      if (!options.dryRun) {
        inFlightProfiles.delete(options.profile.id)
      }
    }
  }

  /** Atomically increments confirmed permanent bounce count on a broker and flags it at threshold. */
  async recordBrokerBounce(broker: Broker): Promise<void> {
    await db.transaction(async (trx) => {
      await Broker.query({ client: trx }).where('id', broker.id).increment('bounce_count', 1)
      await Broker.query({ client: trx })
        .where('id', broker.id)
        .where('bounce_count', '>=', ROTTEN_BOUNCE_THRESHOLD)
        .update({ needs_registry_update: true })
    })
    await broker.refresh()
  }

  async #finalizeBatchRun(
    batchRunId: number,
    status: 'completed' | 'failed',
    lines: BatchRunLine[]
  ): Promise<void> {
    const nowFormatted = formatSqliteUtc(DateTime.utc())
    // Guard with WHERE status = 'running' so a slow worker never overwrites a reclaimed 'failed' batch.
    await BatchRun.query()
      .where('id', batchRunId)
      .where('status', 'running')
      .update({
        status,
        summary_json: JSON.stringify(lines),
        completed_at: nowFormatted,
        updated_at: nowFormatted,
      })
  }

  async #executeBatch(options: RunBatchOptions): Promise<BatchRunLine[]> {
    const now = options.now ?? DateTime.utc()
    const query = Broker.query()
      .where('is_active', true)
      .where('needs_registry_update', false)
      .orderBy('id', 'asc')
    if (options.tier !== 'all') {
      query.where('tier', options.tier)
    }
    const brokers = await query
    const planned = await this.listPlannedTasks(options.profile, brokers, now)
    let emailTasks = planned.filter(
      (task) => task.taskKind === 'initial' || task.taskKind === 'followup'
    )
    if (options.selectedBrokerIds !== undefined) {
      const allowed = new Set(options.selectedBrokerIds)
      emailTasks = emailTasks.filter((task) => allowed.has(task.broker.id))
    }

    const cap = Math.max(0, Math.min(options.limit, eraserConfig.sending.maxBatchSize))
    const batch = emailTasks.slice(0, cap)
    const lines: BatchRunLine[] = []

    for (let i = 0; i < batch.length; i++) {
      if (options.signal?.aborted) {
        lines.push({
          brokerSlug: batch[i].broker.slug,
          brokerName: batch[i].broker.name,
          recipient: batch[i].broker.privacyEmail,
          subject: '',
          refId: '',
          disclosedFields: batch[i].disclosedFields,
          kind: 'failed',
          detail: 'Batch interrupted during server shutdown',
        })
        break
      }

      if (options.onHeartbeat) {
        await options.onHeartbeat()
      }

      const task = batch[i]
      const refId = this.buildRefId(task.broker.slug, now)
      const rendered =
        task.taskKind === 'initial'
          ? this.#templates.buildInitialRequest(options.profile, task.broker, refId)
          : this.#templates.buildFollowupRequest({
              profile: options.profile,
              broker: task.broker,
              refId,
              previousRef: task.previousRef ?? 'N/A',
              originalSentDate: task.previousSentDate ?? 'an earlier date',
            })

      if (options.dryRun) {
        lines.push({
          brokerSlug: task.broker.slug,
          brokerName: task.broker.name,
          recipient: rendered.recipient,
          subject: rendered.subject,
          refId,
          disclosedFields: rendered.disclosedFields,
          kind: 'would_send',
          detail: `${task.taskKind} (${task.reason})`,
        })
        continue
      }

      const claimedAttempt = await db.transaction(async (trx) => {
        const record = await BrokerCase.firstOrCreate(
          { familyProfileId: options.profile.id, brokerId: task.broker.id },
          {
            familyProfileId: options.profile.id,
            brokerId: task.broker.id,
            status: 'not_started',
            reminderCount: 0,
            lastRefId: '',
            latestReplySnippet: '',
            verificationUrl: '',
            needsReview: false,
            notes: '',
          },
          { client: trx }
        )

        // Re-check eligibility inside the transaction so overlapping runs never double-send.
        const currentEffective = record.effectiveStatus(now)
        const eligibleForInitial = task.taskKind === 'initial' && record.status === 'not_started'
        const eligibleForFollowup =
          task.taskKind === 'followup' &&
          currentEffective === 'overdue' &&
          record.sentAt !== null &&
          record.reminderCount < MAX_FOLLOWUP_REMINDERS &&
          !record.needsReview

        if (!eligibleForInitial && !eligibleForFollowup) {
          return null
        }

        record.useTransaction(trx)
        record.status = 'delivery_unknown'
        record.lastRefId = refId
        await record.save()

        const createdEntry = await CaseEntry.create(
          {
            brokerCaseId: record.id,
            entryType: 'outbound_attempt',
            refId,
            messageId: '',
            channel: 'email',
            recipientOrSender: rendered.recipient,
            subject: rendered.subject,
            bodySnippet: `Attempting ${task.taskKind} request`,
            disclosedFieldsJson: JSON.stringify(rendered.disclosedFields),
            suggestedStatus: null,
            verificationUrl: '',
            occurredAt: now,
            reviewedAt: now,
          },
          { client: trx }
        )

        return { brokerCase: record, entry: createdEntry }
      })

      if (!claimedAttempt) {
        continue
      }

      const { brokerCase, entry } = claimedAttempt

      let sentResult: unknown
      try {
        sentResult = await mail.send(
          new GdprErasureNotification({
            recipient: rendered.recipient,
            subject: rendered.subject,
            body: rendered.body,
            refId,
            fromEmail: options.profile.fromEmail,
            fromName: options.profile.agentName ?? options.profile.fullName,
            replyToEmail: options.profile.replyToEmail ?? options.profile.fromEmail,
          })
        )
      } catch (err) {
        const hardBounce = isHardRecipientBounce(err)
        const fatalConfig = isFatalTransportConfigError(err)
        const safeDetail = safeTransportErrorCode(err)

        logger.error(
          { err, broker: task.broker.slug, hardBounce, fatalConfig, detail: safeDetail },
          'Failed to send GDPR erasure email'
        )

        await db.transaction(async (trx) => {
          brokerCase.useTransaction(trx)
          brokerCase.status = hardBounce ? 'bounced' : 'delivery_unknown'
          brokerCase.needsReview = true
          brokerCase.notes = safeDetail
          await brokerCase.save()

          entry.useTransaction(trx)
          entry.entryType = 'outbound_failed'
          entry.bodySnippet = `${task.taskKind} failed: ${safeDetail}`
          await entry.save()
        })

        if (hardBounce) {
          await this.recordBrokerBounce(task.broker)
        }

        lines.push({
          brokerSlug: task.broker.slug,
          brokerName: task.broker.name,
          recipient: rendered.recipient,
          subject: rendered.subject,
          refId,
          disclosedFields: rendered.disclosedFields,
          kind: 'failed',
          detail: safeDetail,
        })

        if (fatalConfig) {
          break
        }
        if (i < batch.length - 1) {
          const stopped = await this.#waitPoliteDelay(options.signal)
          if (stopped) {
            break
          }
        }
        continue
      }

      const messageId =
        typeof sentResult === 'object' && sentResult !== null && 'messageId' in sentResult
          ? String((sentResult as { messageId?: unknown }).messageId ?? '')
          : ''

      await db.transaction(async (trx) => {
        brokerCase.useTransaction(trx)
        brokerCase.status = 'sent'
        if (task.taskKind === 'initial' || !brokerCase.sentAt || !brokerCase.dueAt) {
          brokerCase.sentAt = now
          brokerCase.dueAt = this.#deadlines.computeStatutoryDueDate(now)
        }
        if (task.taskKind === 'followup') {
          brokerCase.reminderCount += 1
        }
        await brokerCase.save()

        entry.useTransaction(trx)
        entry.entryType = 'outbound_email'
        entry.bodySnippet = `${task.taskKind} request`
        entry.messageId = messageId
        await entry.save()
      })

      lines.push({
        brokerSlug: task.broker.slug,
        brokerName: task.broker.name,
        recipient: rendered.recipient,
        subject: rendered.subject,
        refId,
        disclosedFields: rendered.disclosedFields,
        kind: 'sent',
        detail: `Sent ${task.taskKind} request`,
      })

      if (i < batch.length - 1) {
        const stopped = await this.#waitPoliteDelay(options.signal)
        if (stopped) {
          break
        }
      }
    }

    return lines
  }

  async #waitPoliteDelay(signal?: AbortSignal): Promise<boolean> {
    const min = Math.max(0, eraserConfig.sending.minDelayMs)
    const max = Math.max(min, eraserConfig.sending.maxDelayMs)
    if (max === 0) {
      return Boolean(signal?.aborted)
    }
    const jitterMs = Math.floor(min + Math.random() * (max - min))
    try {
      await delay(jitterMs, undefined, { signal })
      return false
    } catch (err) {
      if (isAbortError(err)) {
        return true
      }
      throw err
    }
  }
}
