import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Whether the form said, when it was sent, that the company may fetch the
 * application into a system of its own. Those from before were promised that
 * nothing is left of them when they delete their account, which a copy
 * somewhere else would break, so the API shows no personal data of them.
 */
export default class extends BaseSchema {
  protected tableName = 'applications'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.boolean('fetchable').notNullable().defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('fetchable')
    })
  }
}
