import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The coding exercise of an advert. Tests are lists of {name, input,
 * expected}; an attempt takes a copy of all this when it starts.
 */
export default class extends BaseSchema {
  protected tableName = 'coding_exercises'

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
      table.text('text').notNullable()
      table.jsonb('languages').notNullable()
      table.jsonb('starters').notNullable()
      table.jsonb('visible_tests').notNullable()
      table.jsonb('hidden_tests').notNullable()
      table.smallint('minutes').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
