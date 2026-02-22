import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('application_notes', (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      table.integer('author_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      table.text('body').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['application_id', 'created_at'])
    })

    // One score per team member, so the team sees how far apart it is.
    this.schema.createTable('application_ratings', (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.smallint('score').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.unique(['application_id', 'user_id'])
    })
    this.schema.raw(
      'ALTER TABLE application_ratings ADD CONSTRAINT application_ratings_score_check CHECK (score BETWEEN 1 AND 5)'
    )
  }

  async down() {
    this.schema.dropTable('application_ratings')
    this.schema.dropTable('application_notes')
  }
}
