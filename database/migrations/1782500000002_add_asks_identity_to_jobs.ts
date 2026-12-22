import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The company would like applicants of this advert to have their identity
 * checked. A wish shown to candidates, never a condition for applying.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('jobs', (table) => {
      table.boolean('asks_identity').notNullable().defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable('jobs', (table) => {
      table.dropColumn('asks_identity')
    })
  }
}
