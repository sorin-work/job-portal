import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Full-text search over adverts. The vector is a generated column, so it can
 * never be out of date with the row. Tags live in another table, so their
 * names are copied into tags_text when an advert is saved.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('jobs', (table) => {
      table.text('tags_text').notNullable().defaultTo('')
    })
    this.schema.raw(`
      ALTER TABLE jobs ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(tags_text, '')), 'B') ||
        setweight(to_tsvector('english', coalesce(location, '')), 'B') ||
        setweight(to_tsvector('english', coalesce(description, '')), 'C')
      ) STORED
    `)
    this.schema.raw('CREATE INDEX jobs_search_vector_idx ON jobs USING GIN (search_vector)')
  }

  async down() {
    this.schema.raw('DROP INDEX IF EXISTS jobs_search_vector_idx')
    this.schema.alterTable('jobs', (table) => {
      table.dropColumn('search_vector')
      table.dropColumn('tags_text')
    })
  }
}
