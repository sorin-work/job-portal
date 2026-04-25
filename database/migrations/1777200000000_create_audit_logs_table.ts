import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What employers and admins did, for the company and for moderation. Rows
 * are only ever added; nothing in the app updates or deletes them, and they
 * hold ids and short labels, not CVs, cover letters or note text.
 */
export default class extends BaseSchema {
  protected tableName = 'audit_logs'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table.integer('actor_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      // Kept as text so the row still says who it was after the account is gone.
      table.string('actor_email', 254).nullable()
      table.string('actor_role', 16).nullable()
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('companies.id')
        .onDelete('SET NULL')
      table.string('action', 64).notNullable()
      table.string('subject_type', 32).nullable()
      table.integer('subject_id').nullable()
      table.jsonb('meta').notNullable().defaultTo('{}')
      table.string('ip', 64).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()

      table.index(['company_id', 'created_at'])
      table.index(['action', 'created_at'])
      table.index(['created_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
