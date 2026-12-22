import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * One row per request to a model, for counting and paying. It has no
 * column for the prompt, the answer or the person it was about, on purpose.
 */
export default class extends BaseSchema {
  protected tableName = 'llm_calls'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table.string('purpose', 32).notNullable()
      // Null for what belongs to no company, such as reading a CV.
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('companies.id')
        .onDelete('SET NULL')
      // The company's own model: paid by them, so not part of the budget.
      table.boolean('own_connection').notNullable().defaultTo(false)
      // Null for the environment and for a company's own; the name stays.
      table
        .integer('connection_id')
        .unsigned()
        .nullable()
        .references('llm_connections.id')
        .onDelete('SET NULL')
        .index()
      table.string('connection_name', 80).notNullable()
      table.string('model', 200).notNullable()
      // Null when the server did not say.
      table.integer('input_tokens').nullable()
      table.integer('output_tokens').nullable()
      table.integer('duration_ms').notNullable()
      // `answered`, or the reason of the failure.
      table.string('outcome', 32).notNullable()
      // Billionths of a dollar, at the price of that moment. Null is unknown.
      table.bigInteger('cost').nullable()
      table.timestamp('created_at', { useTz: true }).notNullable().index()
      table.index(['company_id', 'created_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
