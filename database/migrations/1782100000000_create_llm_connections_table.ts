import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Language models the app may use, added by an admin. The key is encrypted
 * with the app key and optional: a model on your own machine has none.
 */
export default class extends BaseSchema {
  protected tableName = 'llm_connections'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.string('name', 80).notNullable().unique()
      table.string('kind', 32).notNullable()
      table.string('base_url', 500).notNullable()
      table.string('model', 200).notNullable()
      table.text('api_key').nullable()
      table.integer('timeout_seconds').notNullable()
      // Room for models that think before they answer, on top of the answer.
      table.integer('thinking_tokens').notNullable()
      table.boolean('enabled').notNullable().defaultTo(true)
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
