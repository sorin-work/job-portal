import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('applications', (table) => {
      // Skills, experience and education as they were when applying. Null for
      // applications from before this column and for anonymised ones.
      table.jsonb('profile_snapshot').nullable()
    })
  }

  async down() {
    this.schema.alterTable('applications', (table) => {
      table.dropColumn('profile_snapshot')
    })
  }
}
