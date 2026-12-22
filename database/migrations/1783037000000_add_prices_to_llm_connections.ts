import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What a connection costs, in millionths of a dollar per million tokens:
 * $0.15 is 150000. Null is "nobody said", which is not the same as free.
 */
export default class extends BaseSchema {
  protected tableName = 'llm_connections'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.integer('input_price').nullable()
      table.integer('output_price').nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumns('input_price', 'output_price')
    })
  }
}
