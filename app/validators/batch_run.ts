import eraserConfig from '#config/eraser'
import vine from '@vinejs/vine'

const MAX_LIMIT = Math.max(25, eraserConfig.sending.maxBatchSize)

/** Validates triggering a dry-run preview or queueing an approved monthly GDPR erasure batch. */
export const runBatchValidator = vine.create({
  familyProfileId: vine.number().withoutDecimals().positive(),
  tier: vine.enum(['core', 'extended', 'all'] as const),
  dryRun: vine.boolean(),
  limit: vine.number().withoutDecimals().min(1).max(MAX_LIMIT),
  requireSelection: vine.boolean().optional(),
  brokerIds: vine
    .array(vine.number().withoutDecimals().positive())
    .distinct()
    .maxLength(MAX_LIMIT)
    .optional(),
})
