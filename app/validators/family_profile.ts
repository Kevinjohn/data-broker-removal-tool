import vine from '@vinejs/vine'

const EMAIL_LIST_REGEX =
  /^\s*[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+(\s*[,\n]\s*[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+)*\s*$/

const familyProfileFields = {
  slug: vine
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{0,31}$/)
    .nullable()
    .optional(),
  fullName: vine.string().trim().minLength(2).maxLength(255),
  aliasesText: vine.string().trim().nullable().optional(),
  emailsText: vine.string().trim().regex(EMAIL_LIST_REGEX),
  ukCity: vine.string().trim().maxLength(120).nullable().optional(),
  ukPostcode: vine.string().trim().maxLength(32).nullable().optional(),
  ieCity: vine.string().trim().maxLength(120).nullable().optional(),
  ieEircode: vine.string().trim().maxLength(32).nullable().optional(),
  jurisdiction: vine.enum(['both', 'uk', 'eu'] as const),
  disclosureLevel: vine.enum(['minimal', 'standard', 'full'] as const).optional(),
  agentName: vine.string().trim().maxLength(255).nullable().optional(),
  agentRelationship: vine.string().trim().maxLength(120).nullable().optional(),
  confirmAuthority: vine.boolean().nullable().optional(),
  fromEmail: vine.string().trim().email().nullable().optional(),
  replyToEmail: vine.string().trim().email().nullable().optional(),
}

/** Validates creation of a family member profile. */
export const familyProfileValidator = vine.create(familyProfileFields)

/** Validates updating an existing family member profile together with its route parameter. */
export const updateFamilyProfileValidator = vine.create({
  params: vine.object({
    id: vine.number().withoutDecimals().positive(),
  }),
  ...familyProfileFields,
})

/** Validates the numeric route parameter for family profile read/delete actions. */
export const familyProfileParamsValidator = vine.create({
  params: vine.object({
    id: vine.number().withoutDecimals().positive(),
  }),
})

/** Validates pagination query for the family profiles list. */
export const listFamilyProfilesValidator = vine.create({
  page: vine.number().withoutDecimals().min(1).optional(),
})
