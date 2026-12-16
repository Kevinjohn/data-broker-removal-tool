import { OperatorService } from '#services/operator_service'
import { inject } from '@adonisjs/core'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/** Provisions a private household operator account without exposing public self-registration. */
export default class EraserCreateOperator extends BaseCommand {
  static commandName = 'eraser:create-operator'
  static description = 'Create or update a private household operator account'
  static options: CommandOptions = { startApp: true }

  @flags.string({ description: 'Operator email address' })
  declare email?: string

  @flags.string({ description: 'Operator full name' })
  declare name?: string

  @flags.string({ description: 'Operator password (omit to enter interactively)' })
  declare password?: string

  @inject()
  async run(operators: OperatorService) {
    const email = this.email ?? (await this.prompt.ask('Operator email address')) ?? ''
    const fullName = this.name ?? (await this.prompt.ask('Operator full name')) ?? ''
    const password = this.password ?? (await this.prompt.secure('Operator password')) ?? ''

    try {
      const { user, created } = await operators.upsertOperator({ email, fullName, password })
      this.logger.success(
        created
          ? `Created operator account: ${user.email}`
          : `Updated operator account: ${user.email}`
      )
    } catch {
      this.logger.error('Provide a valid email address and a password of at least 8 characters.')
      this.exitCode = 1
    }
  }
}
