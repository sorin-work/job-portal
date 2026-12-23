import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * An application that came through somebody's link, with the reward as it was
 * promised that day. Links that were only opened leave no row anywhere.
 */
export default class extends BaseSchema {
  protected tableName = 'referrals'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      // Null when the one who referred has deleted their account.
      table
        .integer('link_id')
        .unsigned()
        .nullable()
        .references('referral_links.id')
        .onDelete('SET NULL')
      // Null when the applicant has deleted theirs without being hired: then
      // the row only counts.
      table
        .integer('application_id')
        .unsigned()
        .nullable()
        .unique()
        .references('applications.id')
        .onDelete('CASCADE')
      table.integer('amount').notNullable()
      table.string('currency', 3).notNullable()
      table.smallint('stay_days').notNullable()
      table.string('status', 16).notNullable().defaultTo('applied')
      table.timestamp('hired_at', { useTz: true }).nullable()
      table.timestamp('confirm_from', { useTz: true }).nullable()
      table.timestamp('asked_at', { useTz: true }).nullable()
      table.timestamp('answered_at', { useTz: true }).nullable()
      table
        .integer('answered_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('paid_at', { useTz: true }).nullable()
      table.integer('paid_by_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.index(['link_id'])
    })
    this.schema.raw(
      "ALTER TABLE referrals ADD CONSTRAINT referrals_status_check CHECK (status IN ('applied', 'waiting', 'due', 'not_due', 'paid'))"
    )
    // A reward belongs to somebody who was hired, and the company has to be
    // able to say about whom it is.
    this.schema.raw(
      "ALTER TABLE referrals ADD CONSTRAINT referrals_hired_check CHECK ((status = 'applied') = (hired_at IS NULL) AND (hired_at IS NULL) = (confirm_from IS NULL) AND (status = 'applied' OR application_id IS NOT NULL))"
    )
    this.schema.raw(
      "ALTER TABLE referrals ADD CONSTRAINT referrals_paid_check CHECK ((status = 'paid') = (paid_at IS NOT NULL))"
    )
    this.schema.raw(
      "CREATE INDEX referrals_to_ask_idx ON referrals (confirm_from) WHERE status = 'waiting' AND asked_at IS NULL"
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
