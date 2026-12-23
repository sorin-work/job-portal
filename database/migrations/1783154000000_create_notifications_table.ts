import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What the bell shows, one row per person and event. A row names the email it
 * belongs to and has the same ids as the queue keeps for it, so nothing in it
 * has to be cleaned out of names or texts. It is read, or not, by one person.
 */
export default class extends BaseSchema {
  protected tableName = 'notifications'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      // For what somebody sees as part of a team: only while they work there.
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('companies.id')
        .onDelete('CASCADE')
        .index()
      table.string('mail', 40).notNullable()
      table.jsonb('data').notNullable()
      // Where it leads. Opening that page is reading it.
      table.string('path', 255).notNullable()
      // The background job it came with: a job that runs twice adds nothing.
      table.string('reference', 64).notNullable()
      table.boolean('in_summary').notNullable().defaultTo(false)
      table.timestamp('read_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable().index()
      table.unique(['user_id', 'reference'])
      table.index(['user_id', 'id'])
    })
    // The number at the bell is asked for with every page.
    this.schema.raw(
      'CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL'
    )
    this.schema.raw(
      'CREATE INDEX notifications_summary_idx ON notifications (user_id) WHERE in_summary'
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
