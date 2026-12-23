import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Tokens with which a company's own systems read its adverts and
 * applications. The token itself is not here, only what recognises it.
 */
export default class extends BaseSchema {
  protected tableName = 'api_tokens'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      // Null once the account is gone; the token has stopped by then.
      table.integer('created_by_id').unsigned().references('users.id').onDelete('SET NULL')
      table.string('name', 80).notNullable()
      // The first part of the token. It finds the row and opens nothing.
      table.string('handle', 16).notNullable().unique()
      table.string('token_hash', 64).notNullable()
      table.specificType('scopes', 'text[]').notNullable()
      table.timestamp('expires_at', { useTz: true }).nullable()
      table.timestamp('last_used_at', { useTz: true }).nullable()
      table.timestamp('revoked_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['company_id', 'id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
