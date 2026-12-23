import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What the team asks applicants of an advert about, when a person asks. A
 * list of {title, lookFor, questions}; a form takes a copy.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_kits'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('job_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('jobs.id')
        .onDelete('CASCADE')
      table.jsonb('topics').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
