import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Tests per skill, their questions, and who took them. An attempt goes with
 * the account; a test and a question are switched off rather than deleted.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('skill_tests', (table) => {
      table.increments('id')
      table.string('name', 40).notNullable()
      // The slug of the skill's tag. Not a reference: tags come and go with
      // the adverts and profiles that use them.
      table.string('slug', 40).notNullable().unique()
      table.boolean('enabled').notNullable().defaultTo(false)
      table.smallint('question_count').notNullable()
      table.smallint('minutes').notNullable()
      table.smallint('pass_percent').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })

    this.schema.createTable('skill_test_questions', (table) => {
      table.increments('id')
      table
        .integer('skill_test_id')
        .unsigned()
        .notNullable()
        .references('skill_tests.id')
        .onDelete('CASCADE')
      table.text('prompt').notNullable()
      // A list of { text, right }.
      table.jsonb('options').notNullable()
      table.timestamp('retired_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.index(['skill_test_id'])
    })

    this.schema.createTable('skill_test_attempts', (table) => {
      table.increments('id')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table
        .integer('skill_test_id')
        .unsigned()
        .notNullable()
        .references('skill_tests.id')
        .onDelete('CASCADE')
      table.string('status', 16).notNullable().defaultTo('running')
      table.timestamp('started_at', { useTz: true }).notNullable()
      table.timestamp('ends_at', { useTz: true }).notNullable()
      table.timestamp('finished_at', { useTz: true }).nullable()
      // Which questions, for drawing others the next time.
      table.specificType('question_ids', 'integer[]').notNullable()
      // The copy of the questions and what was ticked, only while it runs.
      table.jsonb('questions').nullable()
      table.jsonb('answers').nullable()
      table.smallint('needed').notNullable()
      table.smallint('correct').nullable()
      table.timestamp('valid_until', { useTz: true }).nullable()
      // Set while the candidate shows this result to companies.
      table.timestamp('shown_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.index(['user_id', 'skill_test_id'])
      table.check(
        "status in ('running', 'passed', 'failed', 'interrupted')",
        undefined,
        'skill_test_attempts_status_check'
      )
      table.check(
        "(status = 'running') = (finished_at is null) and (status = 'running') = (questions is not null)",
        undefined,
        'skill_test_attempts_running_check'
      )
      // The last guard: nothing but a pass can ever be shown to anybody.
      table.check(
        "(status = 'passed') = (valid_until is not null) and (shown_at is null or status = 'passed')",
        undefined,
        'skill_test_attempts_shown_check'
      )
    })
    this.schema.raw(
      "CREATE UNIQUE INDEX skill_test_attempts_one_running ON skill_test_attempts (user_id) WHERE status = 'running'"
    )
  }

  async down() {
    this.schema.dropTable('skill_test_attempts')
    this.schema.dropTable('skill_test_questions')
    this.schema.dropTable('skill_tests')
  }
}
