import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Since when the candidate may read the scorecard although nothing is decided.
 * Who let them is empty when nobody clicked: asking a person to look again
 * sets the time as well, so that a page somebody waits at does not disappear.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_scorecards'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.timestamp('released_at', { useTz: true }).nullable()
      table
        .integer('released_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('released_by_id')
      table.dropColumn('released_at')
    })
  }
}
