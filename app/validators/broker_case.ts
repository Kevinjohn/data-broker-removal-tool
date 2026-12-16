import { MANUAL_CASE_STATUSES } from '#models/broker_case'
import vine from '@vinejs/vine'

/** Validates manual case status updates and reply triage confirmations. */
export const updateBrokerCaseValidator = vine.create({
  familyProfileId: vine.number().positive(),
  brokerId: vine.number().positive(),
  channel: vine.enum(['email', 'web_form'] as const).optional(),
  status: vine.enum(MANUAL_CASE_STATUSES),
  notes: vine.string().trim().maxLength(1000).nullable().optional(),
})
