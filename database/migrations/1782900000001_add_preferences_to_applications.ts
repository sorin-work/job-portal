import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The preferences as the candidate confirmed them for this advert. Holds
 * only what the employer may see: a private minimum pay is never written.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('applications', (table) => {
      table.jsonb('preferences').nullable()
    })
  }

  async down() {
    this.schema.alterTable('applications', (table) => {
      table.dropColumn('preferences')
    })
  }
}
