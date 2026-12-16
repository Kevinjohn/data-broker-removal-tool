import User from '#models/user'
import vine from '@vinejs/vine'

const operatorValidator = vine.create({
  email: vine.string().trim().toLowerCase().email().maxLength(254),
  fullName: vine.string().trim().maxLength(255),
  password: vine.string().minLength(8).maxLength(255),
})

/** Result of provisioning or updating an operator account. */
export interface ProvisionOperatorResult {
  user: User
  created: boolean
}

/** Validates and provisions private household operator accounts consistently with web login. */
export class OperatorService {
  /** Validates credentials with VineJS (matching /login) and creates or updates the operator. */
  async upsertOperator(input: {
    email: string
    fullName: string
    password: string
  }): Promise<ProvisionOperatorResult> {
    const validated = await operatorValidator.validate(input)
    const existing = await User.findBy('email', validated.email)

    if (existing) {
      existing.merge({
        fullName: validated.fullName,
        password: validated.password,
      })
      await existing.save()
      return { user: existing, created: false }
    }

    const user = await User.create({
      email: validated.email,
      fullName: validated.fullName,
      password: validated.password,
    })
    return { user, created: true }
  }
}
