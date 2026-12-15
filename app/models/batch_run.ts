import { BatchRunSchema } from '#database/schema'
import FamilyProfile from '#models/family_profile'
import { belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

export type BatchRunStatus = 'queued' | 'running' | 'completed' | 'failed'
export type BatchRunTier = 'core' | 'extended' | 'all'

/** A persisted dry-run or live monthly batch run processed asynchronously by the worker. */
export default class BatchRun extends BatchRunSchema {
  @column()
  declare status: BatchRunStatus

  @column()
  declare tier: BatchRunTier

  @belongsTo(() => FamilyProfile)
  declare familyProfile: BelongsTo<typeof FamilyProfile>
}
