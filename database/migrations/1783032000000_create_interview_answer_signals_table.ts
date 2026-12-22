import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * How an interview answer was written, as counts. In a table of its own and
 * not on the message, so that nothing that reads the conversation for a model
 * or for scoring gets it along. It goes with the answer.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_answer_signals'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('message_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('interview_messages.id')
        .onDelete('CASCADE')
      // By the server's clock. Null when it was not running.
      table.smallint('open_seconds').nullable()
      // From the candidate's browser. Null is "not recorded", never zero.
      table.smallint('first_text_seconds').nullable()
      table.smallint('pasted_characters').nullable()
      table.smallint('times_away').nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
