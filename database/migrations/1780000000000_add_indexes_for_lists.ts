import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Indexes for the lists that grew slow on the demo data copied a hundred
 * times over: applicants by advert and date, saved jobs by advert (for the
 * cascade on delete), and listed adverts by publish date.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('applications', (table) => {
      table.index(['job_id', 'created_at'], 'applications_job_created_idx')
    })
    this.schema.alterTable('saved_jobs', (table) => {
      table.index(['job_id'], 'saved_jobs_job_idx')
    })
    this.schema.raw(
      "CREATE INDEX jobs_listed_published_idx ON jobs (published_at DESC) WHERE status = 'published' AND hidden_at IS NULL"
    )
  }

  async down() {
    this.schema.raw('DROP INDEX IF EXISTS jobs_listed_published_idx')
    this.schema.alterTable('saved_jobs', (table) => {
      table.dropIndex(['job_id'], 'saved_jobs_job_idx')
    })
    this.schema.alterTable('applications', (table) => {
      table.dropIndex(['job_id', 'created_at'], 'applications_job_created_idx')
    })
  }
}
