import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A talk with a person about an application: times on offer first, then one
 * that is booked. Goes with the application when the candidate deletes their
 * account.
 */
export default class extends BaseSchema {
  protected tableName = 'talks'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      table.string('status', 12).notNullable().defaultTo('open')
      table.string('cancelled_by', 12).nullable()

      table.smallint('minutes').notNullable()
      table.string('place_kind', 12).notNullable()
      table.string('place', 500).notNullable()
      table.text('message').nullable()

      // How the entry is found again in a calendar, for as long as the talk
      // exists, and how often that entry has changed. SEQUENCE is one less.
      table.uuid('uid').notNullable().unique()
      table.integer('revision').notNullable().defaultTo(0)
      table.timestamp('revised_at', { useTz: true }).nullable()

      // The zones both sides chose, for the times in the emails.
      table.string('team_zone', 64).notNullable()
      table.string('candidate_zone', 64).nullable()

      // What the candidate wrote when no time fitted, or when cancelling.
      table.text('candidate_note').nullable()
      table.timestamp('asked_at', { useTz: true }).nullable()
      table.timestamp('reminded_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
    this.schema.raw(
      `ALTER TABLE talks ADD CONSTRAINT talks_status_check
         CHECK (status IN ('open', 'booked', 'cancelled', 'done'))`
    )
    // One at a time for an application, also when two of the team offer at once.
    this.schema.raw(
      `CREATE UNIQUE INDEX talks_one_open_per_application ON talks (application_id)
         WHERE status IN ('open', 'booked')`
    )
    this.schema.raw('CREATE INDEX talks_application_id_index ON talks (application_id)')
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
