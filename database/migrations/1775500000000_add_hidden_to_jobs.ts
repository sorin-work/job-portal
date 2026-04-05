import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Moderators hide an advert instead of deleting it: the company and its
 * applicants keep their records, the public stops seeing it.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('jobs', (table) => {
      table.timestamp('hidden_at', { useTz: true }).nullable()
      table.string('hidden_reason', 500).nullable()
      table
        .integer('hidden_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
    })
  }

  async down() {
    this.schema.alterTable('jobs', (table) => {
      table.dropColumn('hidden_by_id')
      table.dropColumn('hidden_reason')
      table.dropColumn('hidden_at')
    })
  }
}
