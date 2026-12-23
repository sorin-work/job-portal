import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Addresses that hear about applications, and what was sent to them. A
 * delivery is written in the transaction of the change it tells about, so
 * neither exists without the other. It holds ids and nothing about a person.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('webhooks', (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.string('url', 500).notNullable()
      table.specificType('events', 'text[]').notNullable()
      // Encrypted with the app key. The old one signs too for a day after a change.
      table.text('secret').notNullable()
      table.text('old_secret').nullable()
      table.timestamp('old_secret_until', { useTz: true }).nullable()
      // Since the first failure after the last success.
      table.timestamp('failing_since', { useTz: true }).nullable()
      // It let us wait until we gave up, so it is left alone for a moment.
      table.timestamp('held_until', { useTz: true }).nullable()
      table.timestamp('off_at', { useTz: true }).nullable()
      table.string('off_reason', 16).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.index('company_id')
    })

    this.schema.createTable('webhook_deliveries', (table) => {
      table.increments('id')
      table
        .integer('webhook_id')
        .unsigned()
        .notNullable()
        .references('webhooks.id')
        .onDelete('CASCADE')
      // The same for every address that hears of one event.
      table.uuid('event_id').notNullable()
      table.string('event_type', 40).notNullable()
      table.json('data').notNullable()
      table.string('state', 16).notNullable()
      table.integer('attempts').notNullable().defaultTo(0)
      table.integer('response_status').nullable()
      // Which kind of failure, never what the server said.
      table.string('error', 16).nullable()
      table.integer('duration_ms').nullable()
      table.timestamp('last_attempt_at', { useTz: true }).nullable()
      table.timestamp('delivered_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['webhook_id', 'event_id'])
      table.index(['webhook_id', 'id'])
      table.index('created_at')
    })
  }

  async down() {
    this.schema.dropTable('webhook_deliveries')
    this.schema.dropTable('webhooks')
  }
}
