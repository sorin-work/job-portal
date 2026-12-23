import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Invoices for approved weeks, and the credit notes that take them back.
 *
 * What is printed on one never changes and none is ever deleted, which the
 * triggers see to. Only what happens to it afterwards may be written: whether
 * it is paid, and the two people who can delete their account.
 */
export default class extends BaseSchema {
  async up() {
    // What a company or a contractor wants printed below the name: address, tax number.
    this.schema.createTable('billing_profiles', (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().unique().references('users.id').onDelete('CASCADE')
      table.integer('company_id').unsigned().unique().references('companies.id').onDelete('CASCADE')
      table.text('details').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.check('(user_id IS NULL) <> (company_id IS NULL)', [], 'billing_profiles_owner_check')
    })

    // The last number given out. The row stays locked until the invoice is
    // there, so a number is never missing and never there twice.
    this.schema.createTable('invoice_counters', (table) => {
      table.integer('company_id').unsigned().notNullable().references('companies.id')
      table.boolean('test').notNullable()
      table.integer('last_number').notNullable()
      table.primary(['company_id', 'test'])
    })

    this.schema.createTable('invoices', (table) => {
      table.increments('id')
      table.integer('company_id').unsigned().notNullable().references('companies.id')
      table.integer('engagement_id').unsigned().notNullable().references('engagements.id')
      table.integer('contractor_id').unsigned().references('users.id').onDelete('SET NULL')
      table.integer('issued_by_id').unsigned().references('users.id').onDelete('SET NULL')
      // Made while only pretended money moves. Has a series of numbers of its own.
      table.boolean('test').notNullable()
      table.integer('number').notNullable()
      // As printed: "C12-0007".
      table.string('label', 40).notNullable().unique()
      // The invoice this credit note takes back. Null for an invoice.
      table.integer('credits_id').unsigned().unique().references('invoices.id')
      table.text('credit_reason').nullable()

      table.string('company_name').notNullable()
      table.text('company_details').notNullable()
      table.string('contractor_name').notNullable()
      table.text('contractor_details').notNullable()
      table.string('title').notNullable()
      table.string('currency', 3).notNullable()
      // In the smallest unit. Below zero on a credit note.
      table.bigInteger('subtotal').notNullable()
      table.bigInteger('fee').notNullable()
      table.bigInteger('total').notNullable()
      table.integer('fee_basis_points').notNullable()
      table.timestamp('issued_at', { useTz: true }).notNullable()

      table.string('status', 16).notNullable()
      table.timestamp('paid_at', { useTz: true }).nullable()
      table.string('paid_how', 16).nullable()
      // Something is wrong with the money: no payout until an admin says so.
      table.timestamp('held_at', { useTz: true }).nullable()

      table.unique(['company_id', 'test', 'number'])
      table.index(['engagement_id'])
      table.index(['contractor_id'])
      table.check('total = subtotal + fee', [], 'invoices_total_check')
      table.check(
        '(credits_id IS NULL AND subtotal > 0 AND fee >= 0) OR (credits_id IS NOT NULL AND subtotal < 0 AND fee <= 0)',
        [],
        'invoices_sign_check'
      )
      table.check(
        "status IN ('open', 'paid', 'credited') AND (status = 'paid') = (paid_at IS NOT NULL) AND (status = 'paid') = (paid_how IS NOT NULL)",
        [],
        'invoices_status_check'
      )
      table.check("paid_how IN ('provider', 'outside')", [], 'invoices_paid_how_check')
    })

    this.schema.createTable('invoice_lines', (table) => {
      table.increments('id')
      table.integer('invoice_id').unsigned().notNullable().references('invoices.id')
      table.smallint('position').notNullable()
      // The week it is for. Null for the fee.
      table.integer('timesheet_id').unsigned().references('timesheets.id')
      table.string('description').notNullable()
      table.integer('minutes').nullable()
      table.integer('rate').nullable()
      table.bigInteger('amount').notNullable()
      table.unique(['invoice_id', 'position'])
    })

    // Which approved weeks are on an invoice that still counts. A credit note
    // takes them off, and then they can go on a new one.
    this.schema.createTable('invoiced_weeks', (table) => {
      table.integer('timesheet_id').unsigned().notNullable().references('timesheets.id')
      table.boolean('test').notNullable()
      table.integer('invoice_id').unsigned().notNullable().references('invoices.id').index()
      table.primary(['timesheet_id', 'test'])
    })

    this.schema.raw(`
      CREATE OR REPLACE FUNCTION refuse_change() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION '% on % is not allowed: rows are only ever added', TG_OP, TG_TABLE_NAME;
      END;
      $$ LANGUAGE plpgsql`)
    this.schema.raw(`
      CREATE OR REPLACE FUNCTION keep_invoice_as_issued() RETURNS trigger AS $$
      DECLARE
        before invoices := OLD;
      BEGIN
        before.status := NEW.status;
        before.paid_at := NEW.paid_at;
        before.paid_how := NEW.paid_how;
        before.held_at := NEW.held_at;
        IF NEW.contractor_id IS NULL THEN before.contractor_id := NULL; END IF;
        IF NEW.issued_by_id IS NULL THEN before.issued_by_id := NULL; END IF;
        IF before IS DISTINCT FROM NEW THEN
          RAISE EXCEPTION 'an invoice is not changed once it is issued';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`)
    this.schema.raw(`
      CREATE TRIGGER invoices_as_issued BEFORE UPDATE ON invoices
      FOR EACH ROW EXECUTE FUNCTION keep_invoice_as_issued()`)
    this.schema.raw(`
      CREATE TRIGGER invoices_kept BEFORE DELETE OR TRUNCATE ON invoices
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()`)
    this.schema.raw(`
      CREATE TRIGGER invoice_lines_kept BEFORE UPDATE OR DELETE OR TRUNCATE ON invoice_lines
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()`)
  }

  async down() {
    this.schema.dropTable('invoiced_weeks')
    this.schema.dropTable('invoice_lines')
    this.schema.dropTable('invoices')
    this.schema.dropTable('invoice_counters')
    this.schema.dropTable('billing_profiles')
    this.schema.raw('DROP FUNCTION keep_invoice_as_issued()')
    this.schema.raw('DROP FUNCTION refuse_change()')
  }
}
