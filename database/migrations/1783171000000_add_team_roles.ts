import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Four roles instead of owner and member, the adverts of a hiring manager and
 * the applicants of an interviewer. Members become recruiters, who may do
 * what members could.
 *
 * What was given hangs on the membership: it is gone when somebody leaves,
 * and does not come back with them.
 */
export default class extends BaseSchema {
  async up() {
    for (const name of ['company_members', 'company_invitations']) {
      this.defer(async (db) => {
        await db.from(name).where('role', 'member').update({ role: 'recruiter' })
      })
      // The default was `member`. Without one, every insert has to say it.
      this.schema.raw(`ALTER TABLE ${name} ALTER COLUMN role DROP DEFAULT`)
      this.schema.raw(
        `ALTER TABLE ${name} ADD CONSTRAINT ${name}_role_check
         CHECK (role IN ('owner', 'recruiter', 'hiring_manager', 'interviewer'))`
      )
    }

    this.schema.createTable('company_member_adverts', (table) => {
      table
        .integer('member_id')
        .unsigned()
        .notNullable()
        .references('company_members.id')
        .onDelete('CASCADE')
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())
      table.primary(['member_id', 'job_id'])
      table.index(['job_id'])
    })

    this.schema.createTable('company_member_applicants', (table) => {
      table
        .integer('member_id')
        .unsigned()
        .notNullable()
        .references('company_members.id')
        .onDelete('CASCADE')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .references('applications.id')
        .onDelete('CASCADE')
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())
      table.primary(['member_id', 'application_id'])
      table.index(['application_id'])
    })
  }

  /**
   * To the version before, everybody who is not an owner is a member who sees
   * every applicant. Hiring managers and interviewers were never meant to, so
   * they lose their place in the company (not their account) and can be
   * invited again. Open invitations for these roles go as well.
   */
  async down() {
    this.schema.dropTable('company_member_applicants')
    this.schema.dropTable('company_member_adverts')
    for (const name of ['company_members', 'company_invitations']) {
      this.schema.raw(`ALTER TABLE ${name} DROP CONSTRAINT ${name}_role_check`)
      this.defer(async (db) => {
        await db.from(name).whereIn('role', ['hiring_manager', 'interviewer']).delete()
        await db.from(name).where('role', 'recruiter').update({ role: 'member' })
      })
      this.schema.raw(`ALTER TABLE ${name} ALTER COLUMN role SET DEFAULT 'member'`)
    }
  }
}
