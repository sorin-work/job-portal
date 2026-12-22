import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * One attempt per application. All of it goes when the candidate deletes
 * their account.
 */
export default class extends BaseSchema {
  protected tableName = 'coding_attempts'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('applications.id')
        .onDelete('CASCADE')
      table
        .integer('invited_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.string('status', 16).notNullable().defaultTo('invited')
      table.string('end_reason', 16).nullable()
      // The exercise as it was at the start; null until then.
      table.jsonb('exercise').nullable()

      table.timestamp('expires_at', { useTz: true }).notNullable()
      table.timestamp('consented_at', { useTz: true }).nullable()
      table.smallint('terms_version').notNullable().defaultTo(1)
      table.timestamp('started_at', { useTz: true }).nullable()
      table.timestamp('finished_at', { useTz: true }).nullable()
      table.timestamp('declined_at', { useTz: true }).nullable()

      // The clock stands still during a run and while the runner is down.
      table.integer('seconds_used').notNullable().defaultTo(0)
      table.timestamp('clock_started_at', { useTz: true }).nullable()
      table.smallint('runs_used').notNullable().defaultTo(0)

      // The last code that arrived here, by a run or on its own.
      table.string('language', 20).nullable()
      table.text('code').nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      // For the task that closes what was left open.
      table.index(['status'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
