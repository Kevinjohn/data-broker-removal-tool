import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'brokers'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('slug', 80).notNullable().unique()
      table.string('name', 255).notNullable()
      table.string('category', 64).notNullable().defaultTo('marketing_broker')
      table.string('region', 16).notNullable().defaultTo('global')
      table.string('method', 16).notNullable().defaultTo('email')
      table.string('tier', 16).notNullable().defaultTo('core')
      table.string('difficulty', 16).notNullable().defaultTo('easy')
      table.boolean('is_active').notNullable().defaultTo(true)
      table.integer('bounce_count').notNullable().defaultTo(0)
      table.boolean('needs_registry_update').notNullable().defaultTo(false)
      table.string('privacy_email', 255).notNullable().defaultTo('')
      table.string('opt_out_url', 512).notNullable().defaultTo('')
      table.integer('recheck_days').notNullable().defaultTo(90)
      table.text('notes').notNullable().defaultTo('')

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
