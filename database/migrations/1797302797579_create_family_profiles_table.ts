import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'family_profiles'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table
        .integer('user_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.string('slug', 64).notNullable()
      table.string('full_name', 255).notNullable()
      table.text('aliases_json').notNullable().defaultTo('[]')
      table.text('emails_json').notNullable().defaultTo('[]')
      table.string('uk_city', 120).nullable()
      table.text('uk_postcode').nullable()
      table.string('ie_city', 120).nullable()
      table.text('ie_eircode').nullable()
      table.string('jurisdiction', 16).notNullable().defaultTo('both')
      table.string('disclosure_level', 16).notNullable().defaultTo('minimal')
      table.string('agent_name', 255).nullable()
      table.string('agent_relationship', 120).nullable()
      table.timestamp('authority_confirmed_at').nullable()
      table.string('from_email', 255).nullable()
      table.string('reply_to_email', 255).nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['user_id', 'slug'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
