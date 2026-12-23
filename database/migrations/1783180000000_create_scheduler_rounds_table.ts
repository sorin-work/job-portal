import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * One row: when a scheduler last went through all of its tasks. Written over
 * after every round, and read by the page /admin/background.
 */
export default class extends BaseSchema {
  protected tableName = 'scheduler_rounds'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.smallint('id').primary()
      table.timestamp('ended_at', { useTz: true }).notNullable()
      // The pause between two rounds, to know when the next one is overdue.
      table.integer('every_minutes').notNullable()
      // Names of the tasks that threw or hung.
      table.jsonb('failed').notNullable()
      table.check('id = 1', [], 'scheduler_rounds_single')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
