import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Which connection serves which purpose. No row means "the same as default".
 * A null connection is the one from the LLM_* environment variables, which
 * has no row of its own. A connection in use cannot be deleted: its purpose
 * would quietly move to another model, perhaps one outside the building.
 */
export default class extends BaseSchema {
  protected tableName = 'llm_assignments'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.string('purpose', 32).primary()
      table
        .integer('connection_id')
        .unsigned()
        .nullable()
        .references('llm_connections.id')
        .onDelete('RESTRICT')
        .index()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
