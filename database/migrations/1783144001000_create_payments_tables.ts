import { BaseSchema } from '@adonisjs/lucid/schema'

/** Money that comes in for invoices and goes out to contractors. */
export default class extends BaseSchema {
  async up() {
    // An account at the payment provider. Bank details are there, not here.
    this.schema.createTable('payout_accounts', (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('provider', 32).notNullable()
      table.boolean('test').notNullable()
      // The idempotency key, stored before the provider is asked.
      table.uuid('reference').notNullable().unique()
      table.string('country', 2).notNullable()
      table.string('account_id').nullable()
      table.string('status', 16).notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.unique(['user_id', 'provider', 'test'])
      table.unique(['provider', 'account_id'])
      table.check(
        "status IN ('incomplete', 'checking', 'ready', 'closed')",
        [],
        'payout_accounts_status_check'
      )
    })

    // One attempt of a company to pay an invoice.
    this.schema.createTable('invoice_payments', (table) => {
      table.increments('id')
      table.integer('invoice_id').unsigned().notNullable().references('invoices.id').index()
      table.integer('started_by_id').unsigned().references('users.id').onDelete('SET NULL')
      table.string('provider', 32).notNullable()
      table.boolean('test').notNullable()
      table.uuid('reference').notNullable().unique()
      table.string('session_id').nullable()
      table.string('provider_payment_id').nullable().index()
      table.string('source_id').nullable()
      table.string('status', 16).notNullable()
      // What we asked for, and what came.
      table.bigInteger('amount').notNullable()
      table.string('currency', 3).notNullable()
      table.bigInteger('received').nullable()
      table.string('received_currency', 3).nullable()
      // Whether it settled the invoice. False: too much, too little or twice.
      table.boolean('matched').nullable()
      // Goes up with every answer written down, so that an older one is noticed.
      table.integer('sync_count').notNullable().defaultTo(0)
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.unique(['provider', 'session_id'])
      table.check(
        "status IN ('starting', 'open', 'processing', 'paid', 'failed', 'expired')",
        [],
        'invoice_payments_status_check'
      )
      table.check(
        "(status = 'paid') = (matched IS NOT NULL) AND (status = 'paid') = (received IS NOT NULL)",
        [],
        'invoice_payments_paid_check'
      )
    })
    // Two people of a company who pay at once get the same page to pay on.
    this.schema.raw(`
      CREATE UNIQUE INDEX invoice_payments_one_under_way_idx ON invoice_payments (invoice_id)
      WHERE status IN ('starting', 'open', 'processing')`)

    // Refunds and disputes, as the provider tells of them.
    this.schema.createTable('payment_reversals', (table) => {
      table.increments('id')
      table.integer('payment_id').unsigned().notNullable().references('invoice_payments.id')
      table.string('provider_reversal_id').notNullable()
      table.string('kind', 16).notNullable()
      table.string('state', 16).notNullable()
      table.bigInteger('amount').notNullable()
      table.boolean('undecided').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.unique(['payment_id', 'provider_reversal_id'])
      table.check("kind IN ('refund', 'dispute')", [], 'payment_reversals_kind_check')
      table.check("state IN ('none', 'held', 'gone')", [], 'payment_reversals_state_check')
    })

    // The contractor's share of a payment.
    this.schema.createTable('payouts', (table) => {
      table.increments('id')
      table.integer('invoice_id').unsigned().notNullable().references('invoices.id').index()
      table
        .integer('payment_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('invoice_payments.id')
      table.uuid('reference').notNullable().unique()
      table.string('status', 16).notNullable()
      table.string('problem', 16).nullable()
      table.string('account_id').nullable()
      table.string('transfer_id').nullable().unique()
      table.bigInteger('amount').notNullable()
      table.string('currency', 3).notNullable()
      table.bigInteger('reversed').notNullable().defaultTo(0)
      // When the provider was first asked with this reference.
      table.timestamp('asked_at', { useTz: true }).nullable()
      table.timestamp('sent_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.check(
        "status IN ('waiting', 'sending', 'sent', 'failed', 'review', 'reversed', 'cancelled') AND (status IN ('sent', 'reversed')) = (sent_at IS NOT NULL)",
        [],
        'payouts_status_check'
      )
      table.check("problem IN ('identity', 'account', 'hold', 'gone')", [], 'payouts_problem_check')
      table.check('reversed BETWEEN 0 AND amount', [], 'payouts_reversed_check')
    })
    // Never two for an invoice, unless the first one came back or never went.
    this.schema.raw(`
      CREATE UNIQUE INDEX payouts_one_for_an_invoice_idx ON payouts (invoice_id)
      WHERE status NOT IN ('reversed', 'cancelled')`)

    // What the provider told us, by its number, so that nothing counts twice
    // and nothing is lost when a worker stops. Ids only.
    this.schema.createTable('payment_events', (table) => {
      table.increments('id')
      table.string('provider', 32).notNullable()
      table.string('event_id').notNullable()
      table.jsonb('about').notNullable()
      table.timestamp('received_at', { useTz: true }).notNullable()
      table.timestamp('processed_at', { useTz: true }).nullable()
      table.unique(['provider', 'event_id'])
    })
    this.schema.raw(
      'CREATE INDEX payment_events_waiting_idx ON payment_events (received_at) WHERE processed_at IS NULL'
    )

    // The memory of the mock provider. Empty with a real one.
    this.schema.createTable('payment_mock_objects', (table) => {
      table.string('id').primary()
      table.string('kind', 16).notNullable()
      table.jsonb('state').notNullable()
    })
  }

  async down() {
    this.schema.dropTable('payment_mock_objects')
    this.schema.dropTable('payment_events')
    this.schema.dropTable('payouts')
    this.schema.dropTable('payment_reversals')
    this.schema.dropTable('invoice_payments')
    this.schema.dropTable('payout_accounts')
  }
}
