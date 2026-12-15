import vine from '@vinejs/vine'

/**
 * Validator to use before validating operator credentials during login.
 */
export const loginValidator = vine.create({
  email: vine.string().trim().toLowerCase().email().maxLength(254),
  password: vine.string().minLength(1),
})
