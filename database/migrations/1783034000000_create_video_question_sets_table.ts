import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The questions of an advert that applicants can be asked to answer on video.
 * A list of {prompt, seconds}; an invitation takes a copy.
 */
export default class extends BaseSchema {
  protected tableName = 'video_question_sets'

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
      table.text('introduction').nullable()
      table.jsonb('questions').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
