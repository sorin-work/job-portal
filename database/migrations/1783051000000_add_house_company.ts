import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * One company may belong to whoever runs the board: its admins post adverts
 * in its name without being members. The index allows a single such row, and
 * the check keeps moderators from suspending the company they work for.
 *
 * `jobs.client` is for adverts of that company only: "a logistics company in
 * Rotterdam", for whom the board looks for somebody.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('companies', (table) => {
      table.boolean('is_house').notNullable().defaultTo(false)
    })
    this.schema.raw(
      'CREATE UNIQUE INDEX companies_one_house_idx ON companies (is_house) WHERE is_house'
    )
    this.schema.raw(
      'ALTER TABLE companies ADD CONSTRAINT companies_house_not_suspended CHECK (NOT is_house OR suspended_at IS NULL)'
    )
    this.schema.alterTable('jobs', (table) => {
      table.string('client', 120).nullable()
    })
  }

  async down() {
    this.schema.alterTable('jobs', (table) => {
      table.dropColumn('client')
    })
    this.schema.raw('ALTER TABLE companies DROP CONSTRAINT companies_house_not_suspended')
    this.schema.raw('DROP INDEX companies_one_house_idx')
    this.schema.alterTable('companies', (table) => {
      table.dropColumn('is_house')
    })
  }
}
