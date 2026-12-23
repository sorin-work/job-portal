import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The hours of one week. An approved row is never changed again; what was
 * wrong with it goes into another row for the same week, numbered by
 * `correction`, that holds the difference.
 */
export default class extends BaseSchema {
  protected tableName = 'timesheets'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('engagement_id')
        .unsigned()
        .notNullable()
        .references('engagements.id')
        .onDelete('CASCADE')
      table.date('week_starts_on').notNullable()
      // 0 for the week itself, 1 and up for its corrections.
      table.smallint('correction').notNullable().defaultTo(0)
      table.string('status', 16).notNullable().defaultTo('draft')
      // Goes up with everything the approver would see differently.
      table.integer('version').notNullable().defaultTo(1)
      // The sum of the days. Below zero for a correction that takes time away.
      table.integer('minutes').notNullable().defaultTo(0)
      // Both from the approval: the money in hundredths, and the limit then.
      table.integer('amount').nullable()
      table.integer('weekly_limit_minutes').nullable()
      table.text('correction_reason').nullable()
      table.text('return_reason').nullable()
      table.timestamp('submitted_at', { useTz: true }).nullable()
      // When the team was told, null while the mail is still to come.
      table.timestamp('announced_at', { useTz: true }).nullable()
      table.timestamp('approved_at', { useTz: true }).nullable()
      table
        .integer('approved_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.unique(['engagement_id', 'week_starts_on', 'correction'])
      table.index(['status'])
      table.check(
        "status IN ('draft', 'submitted', 'returned', 'approved')",
        [],
        'timesheets_status_check'
      )
      table.check('extract(isodow from week_starts_on) = 1', [], 'timesheets_monday_check')
      table.check('correction >= 0', [], 'timesheets_correction_check')
      table.check(
        "(status = 'approved') = (approved_at IS NOT NULL) AND (status = 'approved') = (amount IS NOT NULL) AND (status = 'approved') = (weekly_limit_minutes IS NOT NULL)",
        [],
        'timesheets_approved_check'
      )
    })
    // A second correction waits until the first one is decided: it is the
    // difference to what is approved.
    this.schema.raw(
      "CREATE UNIQUE INDEX timesheets_one_open_correction_idx ON timesheets (engagement_id, week_starts_on) WHERE correction > 0 AND status <> 'approved'"
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
