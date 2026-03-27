import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'job_alerts'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.string('name', 120).notNullable()
      // The search as a query string, the same one the job list reads.
      table.string('query', 1000).notNullable().defaultTo('')
      table.string('frequency', 8).notNullable().defaultTo('daily')
      // Only lets its holder switch this one alert off.
      table.string('unsubscribe_token', 64).notNullable().unique()
      table.timestamp('last_sent_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['frequency', 'last_sent_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
