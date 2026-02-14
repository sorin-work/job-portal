import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('applications', (table) => {
      table.increments('id')
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      // Null once the candidate deleted their account; the row stays,
      // anonymised, so the employer's counts and history still add up.
      table
        .integer('candidate_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      // Copied when applying, so a later profile edit does not change what
      // the employer received.
      table.string('candidate_name', 120).notNullable()
      table.string('candidate_email', 254).nullable()
      table.string('candidate_phone', 40).nullable()
      table.string('candidate_headline', 140).nullable()
      table.text('cover_letter').nullable()
      table.string('cv_path', 200).nullable()
      table.string('cv_name', 200).nullable()
      table.string('status', 16).notNullable().defaultTo('new')
      table.timestamp('withdrawn_at', { useTz: true }).nullable()
      table.timestamp('anonymised_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.unique(['job_id', 'candidate_id'])
      table.index(['job_id', 'status'])
      table.index(['candidate_id'])
    })

    this.schema.createTable('application_answers', (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      table
        .integer('question_id')
        .unsigned()
        .notNullable()
        .references('screening_questions.id')
        .onDelete('CASCADE')
      table.text('answer').notNullable()
      table.unique(['application_id', 'question_id'])
    })
  }

  async down() {
    this.schema.dropTable('application_answers')
    this.schema.dropTable('applications')
  }
}
