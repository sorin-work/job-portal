import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A company's own model, at most one each. It is a table of its own and not
 * a row in `llm_connections`, so that no admin page and no assignment can
 * hand one company's key to the calls of somebody else.
 */
export default class extends BaseSchema {
  protected tableName = 'company_llm_connections'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table
        .integer('company_id')
        .unsigned()
        .primary()
        .references('companies.id')
        .onDelete('CASCADE')
      table.string('kind', 32).notNullable()
      table.string('base_url', 500).notNullable()
      table.string('model', 200).notNullable()
      // Encrypted with the app key.
      table.text('api_key').nullable()
      table.integer('timeout_seconds').notNullable()
      table.integer('thinking_tokens').notNullable()
      table.integer('input_price').nullable()
      table.integer('output_price').nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
