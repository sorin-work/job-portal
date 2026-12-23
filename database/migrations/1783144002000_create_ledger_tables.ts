import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The ledger: double entry, only added to. Names nobody; an invoice it points
 * to may. The database itself refuses to change a row, and to commit a
 * transaction whose entries do not add up to zero.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('ledger_transactions', (table) => {
      table.increments('id')
      // What it is about, like "issue:12". The same thing is never written twice.
      table.string('key', 120).notNullable().unique()
      table.string('kind', 32).notNullable()
      table.boolean('test').notNullable()
      table.string('currency', 3).notNullable()
      table.integer('invoice_id').unsigned().notNullable().references('invoices.id').index()
      table.timestamp('created_at', { useTz: true }).notNullable()
    })
    this.schema.createTable('ledger_entries', (table) => {
      table.increments('id')
      table.integer('transaction_id').unsigned().notNullable().references('ledger_transactions.id')
      table.string('account', 32).notNullable()
      // In the smallest unit: above zero is a debit, below a credit.
      table.bigInteger('amount').notNullable()
      table.unique(['transaction_id', 'account'])
      table.check('amount <> 0', [], 'ledger_entries_amount_check')
      table.check(
        "account IN ('company_owes', 'provider', 'outside', 'disputed', 'contractor_due', 'platform_fee', 'unmatched')",
        [],
        'ledger_entries_account_check'
      )
    })

    for (const name of ['ledger_transactions', 'ledger_entries']) {
      this.schema.raw(`
        CREATE TRIGGER ${name}_kept BEFORE UPDATE OR DELETE OR TRUNCATE ON ${name}
        FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()`)
    }

    // Looked at when everything is written, right before the commit.
    this.schema.raw(`
      CREATE OR REPLACE FUNCTION ledger_adds_up() RETURNS trigger AS $$
      DECLARE
        which integer;
        entries integer;
        total numeric;
      BEGIN
        IF TG_TABLE_NAME = 'ledger_entries' THEN which := NEW.transaction_id; ELSE which := NEW.id; END IF;
        SELECT count(*), coalesce(sum(amount), 0) INTO entries, total
          FROM ledger_entries WHERE transaction_id = which;
        IF entries < 2 OR total <> 0 THEN
          RAISE EXCEPTION 'ledger transaction % does not add up', which;
        END IF;
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql`)
    for (const name of ['ledger_transactions', 'ledger_entries']) {
      this.schema.raw(`
        CREATE CONSTRAINT TRIGGER ${name}_add_up AFTER INSERT ON ${name}
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_adds_up()`)
    }
  }

  async down() {
    this.schema.dropTable('ledger_entries')
    this.schema.dropTable('ledger_transactions')
    this.schema.raw('DROP FUNCTION ledger_adds_up()')
  }
}
