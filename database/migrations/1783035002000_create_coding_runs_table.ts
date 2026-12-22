import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Every time the code was run, with the code as it was. Hidden tests are only
 * run for what was handed in, and their results have a column of their own so
 * that no query for the candidate picks them up by accident.
 */
export default class extends BaseSchema {
  protected tableName = 'coding_runs'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('attempt_id')
        .unsigned()
        .notNullable()
        .references('coding_attempts.id')
        .onDelete('CASCADE')
      table.string('kind', 8).notNullable()
      table.string('status', 16).notNullable()
      table.string('language', 20).notNullable()
      table.text('code').notNullable()
      table.jsonb('visible_results').nullable()
      table.jsonb('hidden_results').nullable()
      table.smallint('tries').notNullable().defaultTo(0)
      // When the request to the runner began, so that a crash frees the run.
      table.timestamp('started_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['attempt_id'])
    })
    // For the task that runs the tests of what was handed in.
    this.schema.raw(
      `CREATE INDEX coding_runs_waiting ON coding_runs (created_at) WHERE kind = 'final' AND status IN ('waiting', 'running')`
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
