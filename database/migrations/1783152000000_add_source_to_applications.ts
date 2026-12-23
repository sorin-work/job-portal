import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * How somebody came to apply, if they let us say: "company_site" for the list
 * of open jobs on the company's own site. Null for everything before, and
 * whenever nothing is known.
 */
export default class extends BaseSchema {
  protected tableName = 'applications'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('source', 30).nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('source')
    })
  }
}
