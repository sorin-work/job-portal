import { BaseSchema } from '@adonisjs/lucid/schema'

/** Time on one day, as the contractor entered it. Days without time have no row. */
export default class extends BaseSchema {
  protected tableName = 'timesheet_days'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('timesheet_id')
        .unsigned()
        .notNullable()
        .references('timesheets.id')
        .onDelete('CASCADE')
      table.date('day').notNullable()
      table.integer('minutes').notNullable()
      table.text('note').nullable()
      // The rate of that day, copied when the week is approved.
      table.integer('rate').nullable()
      table.unique(['timesheet_id', 'day'])
      table.check(
        'minutes BETWEEN -1440 AND 1440 AND minutes <> 0',
        [],
        'timesheet_days_minutes_check'
      )
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
