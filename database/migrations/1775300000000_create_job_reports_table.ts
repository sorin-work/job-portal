import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'job_reports'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      table.integer('reporter_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      table.string('reason', 24).notNullable()
      table.text('details').nullable()
      table.string('status', 16).notNullable().defaultTo('open')
      table
        .integer('resolved_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('resolved_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['status', 'created_at'])
      table.index(['job_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
