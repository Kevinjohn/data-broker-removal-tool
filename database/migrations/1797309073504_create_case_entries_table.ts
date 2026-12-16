import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'case_entries'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table
        .integer('broker_case_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('broker_cases')
        .onDelete('CASCADE')
      table.string('entry_type', 32).notNullable()
      table.string('ref_id', 64).notNullable().defaultTo('').index()
      table.string('message_id', 255).notNullable().defaultTo('').index()
      table.string('channel', 24).notNullable().defaultTo('email')
      table.string('recipient_or_sender', 255).notNullable().defaultTo('')
      table.string('subject', 512).notNullable().defaultTo('')
      table.text('body_snippet').notNullable().defaultTo('')
      table.text('disclosed_fields_json').notNullable().defaultTo('[]')
      table.string('suggested_status', 32).nullable()
      table.string('verification_url', 1024).notNullable().defaultTo('')
      table.timestamp('occurred_at').notNullable()
      table.timestamp('reviewed_at').nullable()
      table.timestamp('alerted_at').nullable()

      table.timestamp('created_at').notNullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
