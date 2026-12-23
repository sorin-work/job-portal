import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Offers on an application. A draft can be edited; from sending on the row
 * keeps what was sent and only its answer and its end are added. Another
 * offer is another row with the next version.
 */
export default class extends BaseSchema {
  protected tableName = 'offers'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      // Counts what was sent to this applicant. Null for a draft.
      table.smallint('version').nullable()
      table.string('status', 16).notNullable().defaultTo('draft')

      table.string('role', 140).notNullable()
      table.string('kind', 16).notNullable()
      // Hundredths, because an hourly rate often has them.
      table.integer('pay_cents').notNullable()
      table.string('pay_currency', 3).notNullable()
      table.string('pay_period', 8).notNullable()
      // 37.5 is a usual week.
      table.decimal('hours_per_week', 4, 1).notNullable()
      table.date('start_date').notNullable()
      table.date('end_date').nullable()
      table.date('valid_until').notNullable()
      // The text with its placeholders.
      table.text('body').notNullable()

      table
        .integer('created_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.integer('sent_by_id').unsigned().nullable().references('users.id').onDelete('SET NULL')

      // What the candidate got, to the letter, and the SHA-256 of it. Text and
      // not jsonb, which would not give the same characters back.
      table.text('record').nullable()
      table.string('record_hash', 64).nullable()
      // How it is signed: "typed", or the name of a provider.
      table.string('signing', 16).nullable()
      table.timestamp('sent_at', { useTz: true }).nullable()
      // The end of valid_until, as a moment.
      table.timestamp('expires_at', { useTz: true }).nullable()
      table.timestamp('reminded_at', { useTz: true }).nullable()

      table.timestamp('accepted_at', { useTz: true }).nullable()
      table.string('signed_name', 160).nullable()

      // Declined, withdrawn, run out or called off.
      table.timestamp('ended_at', { useTz: true }).nullable()
      table.string('withdrawn_because', 16).nullable()
      table.text('decline_reason').nullable()

      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.unique(['application_id', 'version'])
      table.check("(status = 'draft') = (version is null)", [], 'offers_version_once_sent')
      table.check(
        "status = 'draft' or (record is not null and record_hash is not null and signing is not null and sent_at is not null and expires_at is not null)",
        [],
        'offers_sent_is_recorded'
      )
      table.check(
        "(accepted_at is not null) = (status in ('accepted', 'called_off'))",
        [],
        'offers_accepted_at'
      )
    })
    this.schema.raw(
      "create unique index offers_one_draft on offers (application_id) where status = 'draft'"
    )
    this.schema.raw(
      "create unique index offers_one_live on offers (application_id) where status in ('sent', 'accepted')"
    )
    this.schema.raw("create index offers_waiting on offers (expires_at) where status = 'sent'")
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
