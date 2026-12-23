import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import CompanyMember from '#models/company_member'
import type Job from '#models/job'
import type User from '#models/user'

/**
 * A hiring manager who has one advert of the company, and an interviewer who
 * has one of its applicants and takes part in the talk with them.
 */
export async function seedDemoTeam(
  job: Job,
  people: { manager: User; interviewer: User },
  client: TransactionClientContract
) {
  const join = (user: User, role: 'hiring_manager' | 'interviewer') =>
    CompanyMember.create({ companyId: job.companyId, userId: user.id, role }, { client })
  const manager = await join(people.manager, 'hiring_manager')
  const interviewer = await join(people.interviewer, 'interviewer')
  await client.table('company_member_adverts').insert({ member_id: manager.id, job_id: job.id })

  const application = await Application.query({ client })
    .where('job_id', job.id)
    .where('candidate_email', 'candidate@example.com')
    .first()
  if (!application) return
  await client
    .table('company_member_applicants')
    .insert({ member_id: interviewer.id, application_id: application.id })
  const talk = await client.from('talks').where('application_id', application.id).first()
  if (talk) {
    await client.table('talk_people').insert({ talk_id: talk.id, user_id: people.interviewer.id })
  }
}
