import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * How many suggestions of a model went with deleted accounts, per company,
 * kind and month. Only the number stays, so that a file for an auditor can
 * say that something is missing. Nothing here leads to a person.
 */
export default class extends BaseSchema {
  protected tableName = 'forgotten_suggestions'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      // A key of MODEL_USES in app/services/auditor/sources.ts, or
      // `uncounted`: applications of accounts deleted before there was a count.
      table.string('source', 32).notNullable()
      // The first day of the month in UTC in which the suggestions were made.
      table.date('month').notNullable()
      table.integer('count').notNullable()
      table.unique(['company_id', 'source', 'month'])
    })
    this.schema.raw(`
      INSERT INTO forgotten_suggestions (company_id, source, month, count)
      SELECT jobs.company_id, 'uncounted',
             date_trunc('month', applications.created_at AT TIME ZONE 'UTC')::date, count(*)
        FROM applications JOIN jobs ON jobs.id = applications.job_id
       WHERE applications.anonymised_at IS NOT NULL
       GROUP BY 1, 2, 3
    `)
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
