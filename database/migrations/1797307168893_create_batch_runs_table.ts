import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'batch_runs'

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
      table.string('tier', 16).notNullable().defaultTo('core')
      table.string('status', 24).notNullable().defaultTo('queued')
      table.boolean('dry_run').notNullable().defaultTo(true)
      table.integer('limit_count').notNullable().defaultTo(10)
      table.text('selected_broker_ids_json').notNullable().defaultTo('[]')
      table.text('summary_json').notNullable().defaultTo('[]')
      table.timestamp('started_at').nullable()
      table.timestamp('completed_at').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // Enforce at most one active (queued or running) live batch per family profile across processes.
    this.schema.raw(
      "CREATE UNIQUE INDEX batch_runs_one_active_live_per_profile ON batch_runs (family_profile_id) WHERE dry_run = 0 AND status IN ('queued', 'running')"
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
