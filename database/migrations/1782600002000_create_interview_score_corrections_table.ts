import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A person's score for a topic, next to the model's. In a table of its own so
 * that scoring again cannot overwrite it.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_score_corrections'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('scorecard_id')
        .unsigned()
        .notNullable()
        .references('interview_scorecards.id')
        .onDelete('CASCADE')
      // Index into the topics of the interview's guide.
      table.smallint('topic').notNullable()
      // Null is "not enough to say".
      table.smallint('score').nullable()
      table.text('reason').nullable()
      table
        .integer('corrected_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('corrected_at', { useTz: true }).notNullable()
      table.unique(['scorecard_id', 'topic'])
    })
    this.schema.raw(
      'ALTER TABLE interview_score_corrections ADD CONSTRAINT interview_score_corrections_score_check CHECK (score BETWEEN 1 AND 5)'
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
