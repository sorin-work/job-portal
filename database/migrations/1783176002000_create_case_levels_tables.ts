import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What a model suggests about an answer, and what a person says. In two tables,
 * so that neither overwrites the other: people give their levels with or without
 * a model.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('case_suggestions', (table) => {
      table.increments('id')
      table
        .integer('attempt_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('case_attempts.id')
        .onDelete('CASCADE')
      // One entry per point of the attempt's list. Null until a model made some.
      table.jsonb('points').nullable()
      // case_attempts.finished_at as it was. A different one there means that the
      // candidate went on since, and this is about an earlier answer.
      table.timestamp('about_finished_at', { useTz: true }).nullable()
      table.timestamp('suggested_at', { useTz: true }).nullable()
      table.string('connection_name', 80).nullable()
      table.string('model', 200).nullable()
      // Which version of the instructions the model had, see CASE_INSTRUCTIONS.
      table.smallint('instructions').nullable()
      // How many there were. A page says which one it wants replaced.
      table.smallint('round').notNullable().defaultTo(0)

      // How often it was tried, for which end of the attempt, and what came of it.
      table.timestamp('tries_for', { useTz: true }).nullable()
      table.smallint('tries').notNullable().defaultTo(0)
      table.timestamp('next_try_at', { useTz: true }).nullable()
      table.string('problem', 255).nullable()
      // Why the file could not be read, and so why nothing is suggested.
      table.string('unreadable', 16).nullable()

      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })

    this.schema.createTable('case_levels', (table) => {
      table.increments('id')
      table
        .integer('attempt_id')
        .unsigned()
        .notNullable()
        .references('case_attempts.id')
        .onDelete('CASCADE')
      // Index into the points of the attempt's list.
      table.smallint('point').notNullable()
      // Null is "not enough to say".
      table.smallint('level').nullable()
      table.text('reason').nullable()
      table.integer('given_by_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      table.timestamp('given_at', { useTz: true }).notNullable()
      table.unique(['attempt_id', 'point'])
    })
    this.schema.raw(
      'ALTER TABLE case_levels ADD CONSTRAINT case_levels_level_check CHECK (level BETWEEN 1 AND 5)'
    )
  }

  async down() {
    this.schema.dropTable('case_levels')
    this.schema.dropTable('case_suggestions')
  }
}
