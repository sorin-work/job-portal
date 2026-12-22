import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Which explanation the candidate agreed to. Everyone who is here already read
 * the first one, which said that no program scores them.
 */
export default class extends BaseSchema {
  protected tableName = 'interviews'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.smallint('terms_version').notNullable().defaultTo(1)
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('terms_version')
    })
  }
}
