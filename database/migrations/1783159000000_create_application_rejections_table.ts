import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What a company told an applicant with a rejection. It hangs on the step in
 * the history and not on the application: one that is reopened and rejected
 * again has two, and the second does not inherit the words of the first. A
 * rejection without a word has no row.
 */
export default class extends BaseSchema {
  protected tableName = 'application_rejections'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
        .index()
      table
        .integer('status_change_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('application_status_changes.id')
        .onDelete('CASCADE')
      // A key of REJECTION_REASONS in app/domain/rejection.ts.
      table.string('reason', 32).nullable()
      table.text('message').nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.check(
        '(reason is not null or message is not null)',
        [],
        'application_rejections_say_something'
      )
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
