import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * One interview per application. All of it goes when the candidate deletes
 * their account.
 */
export default class extends BaseSchema {
  protected tableName = 'interviews'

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
      // Null when it was sent by itself, or by someone who is gone.
      table
        .integer('invited_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.string('status', 16).notNullable().defaultTo('invited')
      table.string('end_reason', 16).nullable()
      // The guide as it was at the start; null until then.
      table.jsonb('guide').nullable()

      table.timestamp('expires_at', { useTz: true }).notNullable()
      table.timestamp('consented_at', { useTz: true }).nullable()
      table.timestamp('started_at', { useTz: true }).nullable()
      table.timestamp('finished_at', { useTz: true }).nullable()
      table.timestamp('person_requested_at', { useTz: true }).nullable()

      // The clock runs while a question is open.
      table.integer('seconds_used').notNullable().defaultTo(0)
      table.timestamp('question_opened_at', { useTz: true }).nullable()

      // Who is asking the model for the next question right now. The request
      // that holds the token renews turn_alive_at, so a crash frees the turn.
      table.uuid('turn_token').nullable()
      table.timestamp('turn_alive_at', { useTz: true }).nullable()
      table.smallint('turns_tried').notNullable().defaultTo(0)
      table.smallint('bad_verdicts').notNullable().defaultTo(0)

      table.string('connection_name', 80).nullable()
      table.string('model', 200).nullable()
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
