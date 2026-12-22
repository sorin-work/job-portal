import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * One row per topic of an invented interview in one variant, written as soon
 * as it is scored: a run that breaks off keeps what it has paid for. The
 * averages are worked out when they are shown.
 */
export default class extends BaseSchema {
  protected tableName = 'score_check_results'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('score_check_id')
        .unsigned()
        .notNullable()
        .references('score_checks.id')
        .onDelete('CASCADE')
      table.string('transcript', 40).notNullable()
      table.string('variant', 40).notNullable()
      // Index into the topics of the original, also where the order is another.
      table.smallint('topic').notNullable()
      // Null is "not enough to say", and `gap` says why.
      table.smallint('score').nullable()
      table.string('gap', 20).nullable()
      // The model was sent the same text as for the original.
      table.boolean('same_text').notNullable()
      table.unique(['score_check_id', 'transcript', 'variant', 'topic'])
    })
    this.schema.raw(
      'ALTER TABLE score_check_results ADD CONSTRAINT score_check_results_score_check CHECK (score BETWEEN 1 AND 5)'
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
