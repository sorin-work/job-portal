import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Several companies can read the scorecard of a general interview, and each
 * has corrections of its own. Required, so that no correction can be stored
 * without saying who may see it.
 */
export default class extends BaseSchema {
  protected tableName = 'interview_score_corrections'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('companies.id')
        .onDelete('CASCADE')
    })
    this.schema.raw(`
      UPDATE interview_score_corrections AS corrections SET company_id = jobs.company_id
      FROM interview_scorecards AS cards
      JOIN interviews ON interviews.id = cards.interview_id
      JOIN applications ON applications.id = interviews.application_id
      JOIN jobs ON jobs.id = applications.job_id
      WHERE cards.id = corrections.scorecard_id
    `)
    this.schema.alterTable(this.tableName, (table) => {
      table.dropNullable('company_id')
      table.dropUnique(['scorecard_id', 'topic'])
      table.unique(['scorecard_id', 'company_id', 'topic'])
    })
  }

  /** Two companies cannot correct the same topic in the old table. */
  async down() {
    this.schema.raw(`
      DELETE FROM interview_score_corrections AS corrections
      USING interview_scorecards AS cards, interviews
      WHERE cards.id = corrections.scorecard_id
        AND interviews.id = cards.interview_id
        AND interviews.application_id IS NULL
    `)
    this.schema.alterTable(this.tableName, (table) => {
      table.dropUnique(['scorecard_id', 'company_id', 'topic'])
      table.unique(['scorecard_id', 'topic'])
      table.dropColumn('company_id')
    })
  }
}
