import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('jobs', (table) => {
      // Set when the "ends soon" email went out for the current run.
      table.timestamp('reminder_sent_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.alterTable('jobs', (table) => {
      table.dropColumn('reminder_sent_at')
    })
  }
}
