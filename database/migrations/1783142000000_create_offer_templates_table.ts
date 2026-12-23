import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Texts a company starts its offers from. Markdown with placeholders from a
 * fixed list, see app/domain/offer.ts.
 */
export default class extends BaseSchema {
  protected tableName = 'offer_templates'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.string('name', 80).notNullable()
      table.text('body').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.index(['company_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
