import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Matching by meaning. The tables are the same with and without pgvector, and
 * so is this migration: a vector is stored as real[] and becomes pgvector's own
 * type only in a query. That costs nothing that can be measured, and a database
 * whose server loses the extension again can still be read, changed and
 * rolled back.
 */
export default class extends BaseSchema {
  async up() {
    // Most installations run without it; then the feature stays off and the
    // page of the models says why. The same when it takes a superuser.
    this.schema.raw(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
          CREATE EXTENSION IF NOT EXISTS vector;
        END IF;
      EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'pgvector is there, but this role may not create it';
      END $$
    `)

    // One row per model that vectors were computed with. Vectors of two rows are
    // never compared.
    this.schema.createTable('meaning_spaces', (table) => {
      table.increments('id')
      // building, then active, then retired and soon gone.
      table.string('status', 16).notNullable()
      table
        .integer('connection_id')
        .unsigned()
        .nullable()
        .references('llm_connections.id')
        .onDelete('SET NULL')
      // What it was then. A connection that says something else now is another
      // model.
      table.string('connection_name', 80).notNullable()
      table.string('kind', 32).notNullable()
      table.string('base_url', 500).notNullable()
      table.string('model', 200).notNullable()
      table.integer('text_version').notNullable()

      // Null until the model has read the samples. See Scale in meaning.ts.
      table.integer('dimensions').nullable()
      table.specificType('profile_floor', 'double precision').nullable()
      table.specificType('profile_good', 'double precision').nullable()
      table.specificType('search_floor', 'double precision').nullable()
      table.specificType('search_good', 'double precision').nullable()

      table.string('problem', 500).nullable()
      table.timestamp('problem_at', { useTz: true }).nullable()
      table.timestamp('activated_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
    this.schema.raw(
      "ALTER TABLE meaning_spaces ADD CONSTRAINT meaning_spaces_status_check CHECK (status IN ('building', 'active', 'retired'))"
    )
    // One in use and one that is to replace it.
    this.schema.raw(
      "CREATE UNIQUE INDEX meaning_spaces_one_idx ON meaning_spaces (status) WHERE status <> 'retired'"
    )

    for (const [name, column, of] of [
      ['job_vectors', 'job_id', 'jobs.id'],
      ['profile_vectors', 'user_id', 'users.id'],
    ]) {
      this.schema.createTable(name, (table) => {
        table
          .integer('space_id')
          .unsigned()
          .notNullable()
          .references('meaning_spaces.id')
          .onDelete('CASCADE')
        table.integer(column).unsigned().notNullable().references(of).onDelete('CASCADE')
        // SHA-256 of the text as it is now; null before anybody looked.
        table.string('text_hash', 64).nullable()
        table.string('state', 16).notNullable()
        table.specificType('embedding', 'real[]').nullable()
        table.timestamp('updated_at', { useTz: true }).notNullable()
        table.primary(['space_id', column])
        table.index([column])
      })
      // A vector always belongs to the text as it is now, or is not there.
      this.schema.raw(
        `ALTER TABLE ${name} ADD CONSTRAINT ${name}_state_check CHECK (state IN ('waiting', 'ready', 'empty', 'refused') AND (state = 'ready') = (embedding IS NOT NULL))`
      )
      this.schema.raw(
        `CREATE INDEX ${name}_waiting_idx ON ${name} (space_id, ${column}) WHERE state = 'waiting'`
      )
      // Numbers like these cannot be compressed, so nobody should try.
      this.schema.raw(`ALTER TABLE ${name} ALTER COLUMN embedding SET STORAGE EXTERNAL`)
    }

    // Who agreed that their profile goes to the model. No row is a no.
    this.schema.createTable('meaning_consents', (table) => {
      table.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE')
      table.integer('terms').notNullable()
      table.timestamp('agreed_at', { useTz: true }).notNullable()
    })
  }

  async down() {
    // The version before does not know what these are for. The extension stays:
    // it may have been there before, and others may use it.
    this.defer(async (db) => {
      await db.from('llm_assignments').where('purpose', 'embedding').delete()
      await db.from('background_jobs').where('kind', 'vectors').delete()
    })
    this.schema.dropTable('meaning_consents')
    this.schema.dropTable('profile_vectors')
    this.schema.dropTable('job_vectors')
    this.schema.dropTable('meaning_spaces')
  }
}
