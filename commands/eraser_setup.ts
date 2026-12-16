import User from '#models/user'
import { OperatorService } from '#services/operator_service'
import { inject } from '@adonisjs/core'
import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/** Runs first-time local setup: migrations, broker seed, and initial operator account creation. */
export default class EraserSetup extends BaseCommand {
  static commandName = 'eraser:setup'
  static description = 'Run migrations, seed brokers, and create the initial operator account'
  static options: CommandOptions = { startApp: true }

  @inject()
  async run(operators: OperatorService) {
    this.logger.info('Running database migrations...')
    const migrationCommand = await this.kernel.exec('migration:run', ['--force'])
    if (migrationCommand.exitCode && migrationCommand.exitCode !== 0) {
      this.logger.error(
        'Database migrations failed. Fix the error above and re-run pnpm run setup.'
      )
      this.exitCode = migrationCommand.exitCode
      return
    }

    this.logger.info('Seeding active data brokers...')
    const seedCommand = await this.kernel.exec('db:seed', [])
    if (seedCommand.exitCode && seedCommand.exitCode !== 0) {
      this.logger.error('Broker seeding failed. Fix the error above and re-run pnpm run setup.')
      this.exitCode = seedCommand.exitCode
      return
    }

    const existingOperator = await User.query().first()
    if (existingOperator) {
      this.logger.info(
        `Operator account already exists (${existingOperator.email}). Run "node ace eraser:create-operator" to add or update one.`
      )
    } else {
      this.logger.info('Create your private household operator account:')
      const email = (await this.prompt.ask('Operator email address')) ?? ''
      const fullName = (await this.prompt.ask('Operator full name')) ?? ''
      const password = (await this.prompt.secure('Operator password (min 8 characters)')) ?? ''

      try {
        const { user } = await operators.upsertOperator({ email, fullName, password })
        this.logger.success(`Created operator account: ${user.email}`)
      } catch {
        this.logger.error(
          'Provide a valid email address and a password of at least 8 characters, then re-run pnpm run setup.'
        )
        this.exitCode = 1
        return
      }
    }

    this.logger.success('Setup complete!')
    this.logger.info('Next steps:')
    this.logger.info('  1. Start the app: pnpm run dev')
    this.logger.info('  2. Sign in and open http://localhost:3333/setup to test mail & IMAP')
  }
}
