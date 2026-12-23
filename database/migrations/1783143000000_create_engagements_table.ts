import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Somebody who was hired works for a company at a rate per hour. When the
 * contractor deletes their account, this stays for the company's books with an
 * empty `contractor_id`; the name is read from the application, which has
 * become anonymous by then.
 */
export default class extends BaseSchema {
  protected tableName = 'engagements'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      // Without a cascade: approved hours must not go with an application.
      table.integer('application_id').unsigned().notNullable().references('applications.id')
      table
        .integer('contractor_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      // The accepted offer it was made from, if there was one.
      table.integer('offer_id').unsigned().nullable().references('offers.id').onDelete('SET NULL')
      table.string('title', 140).notNullable()
      // Never changes, so sums over weeks have one currency.
      table.string('currency', 3).notNullable()
      table.integer('weekly_limit_minutes').notNullable()
      table.date('starts_on').notNullable()
      // The last day, null when it is open.
      table.date('ends_on').nullable()
      // Where the contractor is: decides which day it is.
      table.string('time_zone', 64).notNullable()
      // The Monday of the last week a reminder went out for.
      table.date('reminded_for').nullable()
      table
        .integer('created_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.index(['company_id'])
      table.index(['application_id'])
      table.index(['contractor_id'])
      table.check('ends_on IS NULL OR ends_on >= starts_on', [], 'engagements_dates_check')
      table.check('weekly_limit_minutes BETWEEN 1 AND 10080', [], 'engagements_limit_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
