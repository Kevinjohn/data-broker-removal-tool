import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'broker_cases'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table
        .integer('family_profile_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('family_profiles')
        .onDelete('CASCADE')
      table
        .integer('broker_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('brokers')
        .onDelete('CASCADE')
      table.string('status', 32).notNullable().defaultTo('not_started')
      table.integer('reminder_count').notNullable().defaultTo(0)
      table.string('last_ref_id', 64).notNullable().defaultTo('')
      table.timestamp('sent_at').nullable()
      table.timestamp('due_at').nullable()
      table.timestamp('next_recheck_at').nullable()
      table.timestamp('last_reply_at').nullable()
      table.text('latest_reply_snippet').notNullable().defaultTo('')
      table.string('verification_url', 1024).notNullable().defaultTo('')
      table.boolean('needs_review').notNullable().defaultTo(false)
      table.string('suggested_status', 32).nullable()
      table.text('notes').notNullable().defaultTo('')

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['family_profile_id', 'broker_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
