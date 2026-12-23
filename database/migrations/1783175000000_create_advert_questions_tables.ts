import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Questions about an advert, in three tables that have to stay apart:
 *
 * - `machine_answers`: what a model answered, to answer the same question again
 *   without asking it. The question itself and who asked are not stored.
 * - `advert_questions`: what somebody asked the team. Goes with their account.
 * - `published_answers`: questions with answers that stand on the advert for
 *   everybody, in the words of the company. They know nobody: a question points
 *   at what came of it, and nothing points back.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('jobs', (table) => {
      // Whether a model answers questions about this advert before the team does.
      table.boolean('ai_answers').notNullable().defaultTo(true)
    })

    this.schema.createTable('machine_answers', (table) => {
      table.increments('id')
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      // SHA-256 of the question and of everything it was answered from.
      table.string('question_hash', 64).notNullable()
      table.string('texts_hash', 64).notNullable()
      // A key of SOURCES in app/domain/advert_questions.ts. Null with the quote:
      // the page does not say it.
      table.string('source', 16).nullable()
      table.text('quote').nullable()
      // Null as well when only the sentence was fit to be shown.
      table.text('answer').nullable()
      table.string('model', 200).notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['job_id', 'question_hash'])
      table.check(
        '((quote is null) = (source is null) and (answer is null or quote is not null))',
        [],
        'machine_answers_have_a_quote'
      )
    })

    this.schema.createTable('published_answers', (table) => {
      table.increments('id')
      table
        .integer('job_id')
        .unsigned()
        .notNullable()
        .references('jobs.id')
        .onDelete('CASCADE')
        .index()
      table.text('question').notNullable()
      table.text('answer').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()
    })

    this.schema.createTable('advert_questions', (table) => {
      table.increments('id')
      table
        .integer('job_id')
        .unsigned()
        .notNullable()
        .references('jobs.id')
        .onDelete('CASCADE')
        .index()
      table
        .integer('asker_id')
        .unsigned()
        .notNullable()
        .references('users.id')
        .onDelete('CASCADE')
        .index()
      table.text('question').notNullable()
      table.timestamp('asked_at', { useTz: true }).notNullable()

      table.text('answer').nullable()
      table.timestamp('answered_at', { useTz: true }).nullable()
      table
        .integer('answered_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table
        .integer('published_answer_id')
        .unsigned()
        .nullable()
        .references('published_answers.id')
        .onDelete('SET NULL')

      // The two other ways to end, of which there is one at most.
      table.timestamp('set_aside_at', { useTz: true }).nullable()
      table.timestamp('ended_at', { useTz: true }).nullable()
      table.check(
        '((answer is null) = (answered_at is null) and num_nonnulls(answered_at, set_aside_at, ended_at) <= 1)',
        [],
        'advert_questions_end_once'
      )
    })
  }

  async down() {
    this.schema.dropTable('advert_questions')
    this.schema.dropTable('published_answers')
    this.schema.dropTable('machine_answers')
    this.schema.alterTable('jobs', (table) => {
      table.dropColumn('ai_answers')
    })
    this.defer(async (db) => {
      await db.from('llm_assignments').where('purpose', 'advert_question').delete()
    })
  }
}
