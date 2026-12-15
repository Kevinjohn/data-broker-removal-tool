import { BrokerCaseSchema } from '#database/schema'
import Broker from '#models/broker'
import CaseEntry from '#models/case_entry'
import FamilyProfile from '#models/family_profile'
import { belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'

/** Authoritative persisted statuses for a family-member × data-broker case. */
export const STORED_CASE_STATUSES = [
  'not_started',
  'sent',
  'delivery_unknown',
  'awaiting_verification',
  'confirmed_removed',
  'suppressed',
  'no_data_found',
  'bounced',
  'refused',
  'manual_pending',
] as const

/** Stored statuses selectable manually by an operator (never includes derived 'overdue'). */
export const MANUAL_CASE_STATUSES = [
  'not_started',
  'sent',
  'awaiting_verification',
  'confirmed_removed',
  'suppressed',
  'no_data_found',
  'manual_pending',
  'bounced',
  'refused',
] as const

/** Effective statuses available for dashboard filtering (stored statuses + derived 'overdue'). */
export const FILTERABLE_CASE_STATUSES = [...STORED_CASE_STATUSES, 'overdue'] as const

/** Persisted lifecycle state for a BrokerCase row. */
export type StoredCaseStatus = (typeof STORED_CASE_STATUSES)[number]

/** Effective display status (stored statuses plus dynamically derived 'overdue'). */
export type CaseStatus = (typeof FILTERABLE_CASE_STATUSES)[number]

/** Options for transitioning a broker case to a new authoritative status. */
export interface TransitionCaseOptions {
  status: StoredCaseStatus
  recheckDays: number
  now?: DateTime
  notes?: string
  sentAt?: DateTime | null
  dueAt?: DateTime | null
  verificationUrl?: string
  clearReview?: boolean
}

export const RESOLVED_CASE_STATUSES: ReadonlySet<CaseStatus> = new Set<CaseStatus>([
  'confirmed_removed',
  'suppressed',
  'no_data_found',
])

/** One ongoing removal case per family member and data broker, backed by immutable case entries. */
export default class BrokerCase extends BrokerCaseSchema {
  @column()
  declare status: StoredCaseStatus

  @belongsTo(() => FamilyProfile)
  declare familyProfile: BelongsTo<typeof FamilyProfile>

  @belongsTo(() => Broker)
  declare broker: BelongsTo<typeof Broker>

  @hasMany(() => CaseEntry)
  declare entries: HasMany<typeof CaseEntry>

  /** Derives whether this case has passed its statutory deadline without mutating the database. */
  isPastDeadline(now: DateTime = DateTime.utc()): boolean {
    return this.status === 'sent' && this.dueAt !== null && now > this.dueAt
  }

  /** Returns the effective display status, deriving overdue dynamically on read. */
  effectiveStatus(now: DateTime = DateTime.utc()): CaseStatus {
    if (this.isPastDeadline(now)) {
      return 'overdue'
    }
    return this.status
  }

  /** Applies an authoritative status transition while keeping coupled timestamps consistent. */
  applyTransition(options: TransitionCaseOptions): void {
    const now = options.now ?? DateTime.utc()
    this.status = options.status

    if (RESOLVED_CASE_STATUSES.has(options.status)) {
      this.nextRecheckAt = now.plus({ days: options.recheckDays })
      this.verificationUrl = ''
    } else if (options.status === 'awaiting_verification') {
      this.nextRecheckAt = null
      if (options.verificationUrl !== undefined) {
        this.verificationUrl = options.verificationUrl
      }
    } else if (options.status === 'sent') {
      this.nextRecheckAt = null
      this.verificationUrl = ''
      if (options.sentAt !== undefined) {
        this.sentAt = options.sentAt
      } else if (!this.sentAt) {
        this.sentAt = now
      }
      if (options.dueAt !== undefined) {
        this.dueAt = options.dueAt
      }
    } else if (options.status === 'not_started') {
      this.sentAt = null
      this.dueAt = null
      this.nextRecheckAt = null
      this.verificationUrl = ''
      this.reminderCount = 0
    } else {
      this.nextRecheckAt = null
      this.verificationUrl = ''
    }

    if (options.clearReview) {
      this.needsReview = false
      this.suggestedStatus = null
    }
    if (options.notes !== undefined) {
      this.notes = options.notes
    }
  }
}
