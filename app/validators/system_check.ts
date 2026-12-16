import vine from '@vinejs/vine'

/** Validates diagnostic actions triggered from the System Check screen. */
export const systemCheckActionValidator = vine.create({
  action: vine.enum(['test_mail', 'test_imap'] as const),
})
