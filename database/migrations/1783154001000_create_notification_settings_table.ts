import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * How somebody wants to hear of what. No row, and a kind that is not in
 * `choices`, mean an email at once: what everybody got before there was a choice.
 */
export default class extends BaseSchema {
  protected tableName = 'notification_settings'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE')
      table.jsonb('choices').notNullable().defaultTo('{}')
      // Of the browser the choice was made in; for the hour of the summary.
      table.string('time_zone', 64).nullable()
      table.timestamp('summary_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
