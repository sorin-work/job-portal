import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'cv_imports'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      // One at a time: starting again replaces the one before.
      table
        .integer('user_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('users.id')
        .onDelete('CASCADE')
      table.string('status', 16).notNullable()
      // For the candidate to read, and whether trying again can help.
      table.string('error', 255).nullable()
      table.boolean('retryable').notNullable().defaultTo(true)
      table.jsonb('suggestions').nullable()
      // The CV is longer than what was read.
      table.boolean('cut').notNullable().defaultTo(false)
      table.timestamp('created_at', { useTz: true }).notNullable()
      // Touched every few seconds while a CV is being read.
      table.timestamp('updated_at', { useTz: true }).notNullable()

      table.index(['updated_at'])
      table.check(
        "status in ('reading', 'asking', 'ready', 'failed')",
        undefined,
        'cv_imports_status_check'
      )
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
