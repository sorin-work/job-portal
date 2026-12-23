import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A candidate asks that a person looks at their interview again, and what the
 * company answered. One per interview, whatever the app thinks: the interview
 * is unique. The reason is the candidate's, so all of it goes with the
 * interview.
 */
export default class extends BaseSchema {
  protected tableName = 'look_again_requests'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('interview_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('interviews.id')
        .onDelete('CASCADE')
      table.text('reason').notNullable()
      table.timestamp('asked_at', { useTz: true }).notNullable()
      table.timestamp('due_at', { useTz: true }).notNullable()

      // How things were when they asked: which scoring it was about, the
      // score that counted for each topic, and the ids of whoever had
      // corrected one or made the decision.
      table.timestamp('about_scored_at', { useTz: true }).notNullable()
      table.jsonb('scores_before').notNullable()
      table.jsonb('judged_by').notNullable()

      table.timestamp('reminded_at', { useTz: true }).nullable()
      table.timestamp('late_told_at', { useTz: true }).nullable()

      table.text('answer').nullable()
      table.boolean('changed').nullable()
      table.timestamp('answered_at', { useTz: true }).nullable()
      table
        .integer('answered_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      // Kept apart from the ids, which say nothing once an account is gone.
      table.boolean('answered_by_judge').nullable()
    })
    this.schema.raw(`
      ALTER TABLE look_again_requests ADD CONSTRAINT look_again_requests_answer_check CHECK (
        (answered_at IS NULL) = (answer IS NULL)
        AND (answered_at IS NULL) = (changed IS NULL)
        AND (answered_at IS NULL) = (answered_by_judge IS NULL)
      )
    `)
    this.schema.raw(
      'CREATE INDEX look_again_requests_open_index ON look_again_requests (due_at) WHERE answered_at IS NULL'
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
