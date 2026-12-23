import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * One attempt per application, with the answer. All of it goes when the
 * candidate deletes their account.
 */
export default class extends BaseSchema {
  protected tableName = 'case_attempts'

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
      // The case as it was at the start, with the ids of its documents; null until then.
      table.jsonb('task').nullable()

      table.timestamp('expires_at', { useTz: true }).notNullable()
      table.timestamp('consented_at', { useTz: true }).nullable()
      table.smallint('terms_version').notNullable().defaultTo(1)
      // Whether the page said before the start that a model may suggest scores.
      table.boolean('told_of_model').notNullable().defaultTo(false)
      table.timestamp('started_at', { useTz: true }).nullable()
      table.timestamp('finished_at', { useTz: true }).nullable()
      table.timestamp('declined_at', { useTz: true }).nullable()

      // As on coding_attempts: null while the clock stands still, and nothing of
      // more time or breaks is left when it is over.
      table.integer('seconds_used').notNullable().defaultTo(0)
      table.timestamp('clock_started_at', { useTz: true }).nullable()
      table.smallint('minutes_allowed').nullable()
      table.timestamp('break_until', { useTz: true }).nullable()
      table.integer('break_seconds_used').notNullable().defaultTo(0)

      // The answer: what was written, a file, or both.
      table.text('answer').nullable()
      table.timestamp('answer_saved_at', { useTz: true }).nullable()
      table.string('file_key', 80).nullable().unique()
      table.string('file_name', 160).nullable()
      table.integer('file_size').nullable()

      // What the team said to somebody who would rather do it in another way.
      table.string('way_answer', 16).nullable()
      table.timestamp('way_answered_at', { useTz: true }).nullable()
      table.timestamp('way_reminded_at', { useTz: true }).nullable()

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
