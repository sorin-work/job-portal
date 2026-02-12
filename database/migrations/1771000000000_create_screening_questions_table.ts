import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'screening_questions'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      table.integer('position').notNullable().defaultTo(0)
      table.string('prompt', 300).notNullable()
      table.string('kind', 16).notNullable().defaultTo('text')
      table.boolean('required').notNullable().defaultTo(true)
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['job_id', 'position'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
