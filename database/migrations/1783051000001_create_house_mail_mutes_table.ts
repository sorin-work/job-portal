import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Mail about the board's own adverts that an admin does not want. No row
 * means the admin gets it, so a new admin misses nothing.
 */
export default class extends BaseSchema {
  protected tableName = 'house_mail_mutes'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('topic', 24).notNullable()
      table.primary(['user_id', 'topic'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
