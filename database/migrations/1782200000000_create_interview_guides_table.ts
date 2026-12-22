import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What the interview of an advert is about. The topics are a list of
 * {title, lookFor}; an interview takes a copy of all this when it starts.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_guides'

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
      table.boolean('enabled').notNullable().defaultTo(false)
      table.boolean('invite_everyone').notNullable().defaultTo(false)
      table.text('introduction').nullable()
      table.jsonb('topics').notNullable()
      table.smallint('minutes').notNullable()
      table.smallint('max_questions').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
