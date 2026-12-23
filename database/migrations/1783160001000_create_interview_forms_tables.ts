import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What a colleague wrote about a conversation with an applicant, one form per
 * person and application. A draft until `sent_at`, and never changed after
 * it: corrections are rows of their own. All of it goes when the candidate
 * deletes their account.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('interview_forms', (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      // Null on a sent form whose writer deleted their account.
      table.integer('author_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      // The kit as it was when they began.
      table.jsonb('topics').notNullable()
      // {answers: [{level, note}], recommendation, reason}, see FormContent.
      table.jsonb('content').notNullable()
      // For drafts that are open on two pages, see mayReplace().
      table.integer('version').unsigned().notNullable().defaultTo(0)
      table.string('saved_from', 40).nullable()
      table.timestamp('sent_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.unique(['application_id', 'author_id'])
      table.index(['author_id'])
    })

    this.schema.createTable('interview_form_corrections', (table) => {
      table.increments('id')
      table
        .integer('form_id')
        .unsigned()
        .notNullable()
        .references('interview_forms.id')
        .onDelete('CASCADE')
      // Index into the topics of the form. Null is the recommendation.
      table.smallint('topic').nullable()
      table.string('value', 20).notNullable()
      table.text('reason').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['form_id'])
    })

    // Who reads the forms about an applicant and can therefore write none.
    this.schema.createTable('interview_form_readers', (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['application_id', 'user_id'])
      table.index(['user_id'])
    })
  }

  async down() {
    this.schema.dropTable('interview_form_readers')
    this.schema.dropTable('interview_form_corrections')
    this.schema.dropTable('interview_forms')
  }
}
