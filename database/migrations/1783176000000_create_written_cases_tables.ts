import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * The case of an advert and its documents. A document never changes: another
 * one takes its place, and the old one stays, with `removed_at`, for as long as
 * somebody who began with it is there.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('written_cases', (table) => {
      table.increments('id')
      table
        .integer('job_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('jobs.id')
        .onDelete('CASCADE')
      table.boolean('enabled').notNullable().defaultTo(false)
      table.string('title', 120).notNullable()
      table.text('text').notNullable()
      table.smallint('minutes').notNullable()
      // What a good answer shows: a list of {title, lookFor}.
      table.jsonb('points').notNullable()
      // Whether a model may suggest scores. Each candidate is told before the start.
      table.boolean('suggests_scores').notNullable().defaultTo(false)
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
    this.schema.raw(
      'ALTER TABLE written_cases ADD CONSTRAINT written_cases_minutes_check CHECK (minutes BETWEEN 15 AND 120)'
    )

    this.schema.createTable('case_documents', (table) => {
      table.increments('id')
      table
        .integer('case_id')
        .unsigned()
        .notNullable()
        .references('written_cases.id')
        .onDelete('CASCADE')
      table.string('title', 120).notNullable()
      table.string('kind', 8).notNullable()
      table.text('body').nullable()
      // Under STORAGE_PATH. A file without a row is deleted by the scheduler.
      table.string('file_key', 80).nullable().unique()
      table.string('file_name', 160).nullable()
      table.integer('file_size').nullable()
      table.timestamp('removed_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['case_id'])
    })
    this.schema.raw(
      `ALTER TABLE case_documents ADD CONSTRAINT case_documents_kind_check CHECK (
        (kind = 'pdf' AND file_key IS NOT NULL AND file_name IS NOT NULL AND body IS NULL)
        OR (kind = 'text' AND file_key IS NULL AND body IS NOT NULL))`
    )
  }

  async down() {
    this.schema.dropTable('case_documents')
    this.schema.dropTable('written_cases')
  }
}
