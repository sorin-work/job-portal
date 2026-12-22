import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Sessions the provider still has to delete because the account is gone. A
 * row holds nothing about the person and disappears once the provider
 * confirms, so a provider that is down delays the deletion of its own copy
 * but not of the account.
 */
export default class extends BaseSchema {
  protected tableName = 'identity_redactions'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.string('provider', 32).notNullable()
      table.string('provider_session_id', 255).notNullable()
      table.integer('attempts').notNullable().defaultTo(0)
      table.timestamp('last_attempt_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
