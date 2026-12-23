import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Plans that companies pay the site for. Nothing here has to do with invoices of
 * contractors, their payments or the ledger.
 */
export default class extends BaseSchema {
  async up() {
    // A company as a customer of the provider. Written by
    // app/services/billing/billing_service.ts only, from what the provider says.
    this.schema.createTable('billing_accounts', (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.string('provider', 32).notNullable()
      table.boolean('test').notNullable()
      // The idempotency key, stored before the provider is asked.
      table.uuid('reference').notNullable().unique()
      table.string('customer_id').nullable()

      table.string('subscription_id').nullable()
      table.string('status', 24).nullable()
      table.string('plan', 32).nullable()
      table.string('price').nullable()
      table.timestamp('period_ends_at', { useTz: true }).nullable()
      table.timestamp('ends_at', { useTz: true }).nullable()
      table.timestamp('unpaid_since', { useTz: true }).nullable()

      // The page to pay on that somebody has opened last.
      table.uuid('checkout_reference').nullable()
      table.string('checkout_price').nullable()
      table.string('checkout_id').nullable()
      table.timestamp('checkout_at', { useTz: true }).nullable()

      // Nobody is left in the company: everything has to end at the provider.
      table.timestamp('closing_at', { useTz: true }).nullable()
      table.integer('sync_count').notNullable().defaultTo(0)
      table.timestamp('asked_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.unique(['company_id', 'provider', 'test'])
      table.unique(['provider', 'customer_id'])
      table.check(
        "status IN ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'unpaid', 'paused', 'canceled')",
        [],
        'billing_accounts_status_check'
      )
    })

    // What the provider told us, by its number, so that nothing counts twice
    // and nothing is lost when a worker stops. Ids only.
    this.schema.createTable('billing_events', (table) => {
      table.increments('id')
      table.string('provider', 32).notNullable()
      table.string('event_id').notNullable()
      table.string('customer_id').notNullable()
      table.timestamp('received_at', { useTz: true }).notNullable()
      table.timestamp('processed_at', { useTz: true }).nullable()
      table.unique(['provider', 'event_id'])
    })
    this.schema.raw(
      'CREATE INDEX billing_events_waiting_idx ON billing_events (received_at) WHERE processed_at IS NULL'
    )

    // One row per different search of a company in a month. `search` is a keyed
    // hash: it recognises the same search and does not say what it was.
    this.schema.createTable('talent_search_uses', (table) => {
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.string('month', 7).notNullable()
      table.string('search', 64).notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.primary(['company_id', 'month', 'search'])
    })

    // The right to send the owners one email a month about interviews that
    // were not sent out by themselves.
    this.schema.createTable('interview_limit_notices', (table) => {
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.string('month', 7).notNullable()
      table.timestamp('sent_at', { useTz: true }).notNullable()
      table.primary(['company_id', 'month'])
    })

    // The memory of the mock provider. Empty with a real one.
    this.schema.createTable('billing_mock_objects', (table) => {
      table.string('id').primary()
      table.string('kind', 16).notNullable()
      table.jsonb('state').notNullable()
    })
  }

  async down() {
    this.schema.dropTable('billing_mock_objects')
    this.schema.dropTable('interview_limit_notices')
    this.schema.dropTable('talent_search_uses')
    this.schema.dropTable('billing_events')
    this.schema.dropTable('billing_accounts')
  }
}
