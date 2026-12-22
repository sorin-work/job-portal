import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * How much of the site's models a company may use per calendar month, in
 * billionths of a dollar. The row without a company is the default for all
 * that have none of their own; a null amount is "no limit".
 *
 * `llm_budget_notices` remembers which emails went out. The amount is part of
 * the key, so a raised budget gets its own warning.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('llm_budgets', (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.bigInteger('amount').nullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()
    })
    // One per company and one without: null alone would be allowed twice.
    this.schema.raw(
      'CREATE UNIQUE INDEX llm_budgets_company_unique ON llm_budgets (coalesce(company_id, 0))'
    )

    this.schema.createTable('llm_budget_notices', (table) => {
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.string('month', 7).notNullable()
      table.string('level', 16).notNullable()
      table.bigInteger('amount').notNullable()
      table.timestamp('sent_at', { useTz: true }).notNullable()
      table.primary(['company_id', 'month', 'level', 'amount'])
    })
  }

  async down() {
    this.schema.dropTable('llm_budget_notices')
    this.schema.dropTable('llm_budgets')
  }
}
