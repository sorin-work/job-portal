import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Identity checks by an outside provider. The document, the photos, the
 * name on it, the date of birth and the document number stay with the
 * provider and must never get a column here.
 */
export default class extends BaseSchema {
  protected tableName = 'identity_verifications'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('provider', 32).notNullable()
      // Our own random name for the check, the only thing the provider gets
      // from us. Also makes a repeated "create" return the same session.
      table.uuid('reference').notNullable().unique()
      // Null between our row and the provider's answer.
      table.string('provider_session_id', 255).nullable()
      table.string('status', 16).notNullable().defaultTo('pending')
      table.string('reason', 32).nullable()
      table.string('name_match', 16).nullable()
      table.timestamp('verified_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()

      table.unique(['provider', 'provider_session_id'])
      table.index(['user_id', 'status'])
    })
    // One unfinished check per person.
    this.schema.raw(
      `create unique index identity_verifications_one_open on identity_verifications (user_id)
       where status in ('pending', 'processing', 'failed')`
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
