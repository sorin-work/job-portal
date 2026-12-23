import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Putting an advert back up sets published_at again, so how long it took from
 * the first day to a hire was lost. For adverts that exist already, the first
 * day comes from the activity log, and is never later than the first
 * application.
 */
export default class extends BaseSchema {
  protected tableName = 'jobs'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.timestamp('first_published_at', { useTz: true }).nullable()
    })
    this.schema.raw(`
      UPDATE jobs SET first_published_at = LEAST(
        published_at,
        (SELECT min(created_at) FROM audit_logs
          WHERE action = 'job.publish' AND subject_type = 'job' AND subject_id = jobs.id),
        (SELECT min(created_at) FROM applications WHERE job_id = jobs.id)
      )
      WHERE published_at IS NOT NULL
    `)
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('first_published_at')
    })
  }
}
