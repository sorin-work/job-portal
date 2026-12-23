import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * An offer at an outside signing provider. Offers accepted here, by typing
 * the name, have no row.
 */
export default class extends BaseSchema {
  protected tableName = 'offer_signings'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('offer_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('offers.id')
        .onDelete('CASCADE')
      table.string('provider', 16).notNullable()
      // Ours, so that asking twice for a session gives the same one.
      table.uuid('reference').notNullable().unique()
      table.string('session_id', 200).nullable()
      table.string('status', 16).notNullable().defaultTo('pending')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.unique(['provider', 'session_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
