import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Work that a request should not wait for: emails, reading CVs, scoring. A row
 * says what to do with which record and holds as little else as it can. See
 * docs/background-jobs.md.
 */
export default class extends BaseSchema {
  protected tableName = 'background_jobs'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table.string('kind', 40).notNullable()
      // Ids, not copies. Null as soon as the job is done.
      table.jsonb('payload').nullable()
      // Two unfinished jobs never share a key.
      table.string('key', 120).nullable()
      // Whose data it is about. No foreign key: checking it would lock the
      // user's row in the middle of somebody's transaction. Deleting an
      // account deletes these rows by hand.
      table.integer('user_id').unsigned().nullable()

      table.string('status', 10).notNullable().defaultTo('waiting')
      // Below zero goes last.
      table.smallint('priority').notNullable().defaultTo(0)
      table.smallint('attempts').notNullable().defaultTo(0)
      table.timestamp('run_at', { useTz: true }).notNullable()
      // Names and codes only, never a message.
      table.string('last_error', 200).nullable()

      // Who works on it, until when that counts without a sign of life, and
      // which connection of a language model it uses.
      table.uuid('claim_token').nullable()
      table.timestamp('claimed_until', { useTz: true }).nullable()
      table.string('lane', 60).nullable()

      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()

      table.index(['status', 'updated_at'])
      table.index(['user_id'])
    })
    this.schema.raw(
      `CREATE INDEX background_jobs_open ON background_jobs (priority DESC, run_at, id)
       WHERE status IN ('waiting', 'running')`
    )
    this.schema.raw(
      `CREATE UNIQUE INDEX background_jobs_open_key ON background_jobs (key)
       WHERE status IN ('waiting', 'running')`
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
