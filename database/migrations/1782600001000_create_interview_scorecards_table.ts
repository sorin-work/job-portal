import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What a model suggests about an interview, and the state of asking it. The
 * quotes are the candidate's words, so all of it goes with the interview.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_scorecards'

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

      // The card: one entry per topic of the interview's guide. Null until
      // the first one is made.
      table.jsonb('topics').nullable()
      // interviews.finished_at as it was. A different one there means that
      // the candidate went on since, and the card is out of date.
      table.timestamp('interview_finished_at', { useTz: true }).nullable()
      table.timestamp('scored_at', { useTz: true }).nullable()
      table.string('connection_name', 80).nullable()
      table.string('model', 200).nullable()

      // Who is asking the model right now; see turn_token on interviews.
      table.uuid('run_token').nullable()
      table.timestamp('run_alive_at', { useTz: true }).nullable()

      // How often the scheduler tried, for which end of the interview.
      table.smallint('tries').notNullable().defaultTo(0)
      table.timestamp('tries_for', { useTz: true }).nullable()
      table.timestamp('next_try_at', { useTz: true }).nullable()
      // Why the last try gave no card, in words for the team.
      table.string('problem', 255).nullable()

      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
