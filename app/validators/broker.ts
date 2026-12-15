import { FILTERABLE_CASE_STATUSES } from '#models/broker_case'
import vine from '@vinejs/vine'

/** Validates query filters on the paginated broker dashboard. */
export const listBrokersQueryValidator = vine.create({
  profile: vine.string().trim().optional(),
  q: vine.string().trim().optional(),
  region: vine.enum(['', 'uk', 'eu', 'us', 'global'] as const).optional(),
  category: vine
    .enum([
      '',
      'marketing_broker',
      'location_broker',
      'adtech_broker',
      'b2b_broker',
      'people_search',
      'risk_broker',
    ] as const)
    .optional(),
  tier: vine.enum(['', 'core', 'extended'] as const).optional(),
  difficulty: vine.enum(['', 'easy', 'medium', 'hard'] as const).optional(),
  status: vine.enum(['', ...FILTERABLE_CASE_STATUSES] as const).optional(),
  page: vine.number().min(1).optional(),
})

/** Validates route parameter and optional profile query for viewing a single broker. */
export const showBrokerValidator = vine.create({
  params: vine.object({
    id: vine.number().positive(),
  }),
  profile: vine.string().trim().optional(),
})

/** Validates clearing a paused broker's bounce lock after verifying its address. */
export const updateBrokerValidator = vine.create({
  params: vine.object({
    id: vine.number().positive(),
  }),
  resetBounce: vine.boolean(),
})
