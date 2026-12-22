import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import ApplicationAnswer from '#models/application_answer'
import ApplicationStatusChange from '#models/application_status_change'
import type CandidateProfile from '#models/candidate_profile'
import type Job from '#models/job'
import User from '#models/user'
import ApplicationReceivedNotification from '#mails/application_received_notification'
import NewApplicationNotification from '#mails/new_application_notification'
import type { SharedPreferences } from '#domain/availability'
import { makeSnapshot } from '#domain/profile'
import { loadStructuredProfile } from '#services/profile_service'

/**
 * Making an application, wherever it comes from: the form on the advert or a
 * yes to an invitation from the talent pool.
 */

export type NewApplication = {
  jobId: number
  profile: CandidateProfile | null
  phone: string | null
  /** A copy of the file that belongs to this application. */
  cv: { key: string; name: string } | null
  coverLetter: string | null
  /** What was in the form, never the profile: only that is confirmed. */
  preferences: SharedPreferences | null
  answers: Array<{ questionId: number; answer: string }>
}

/**
 * The application with the copy of the profile, its first line of history and
 * the answers. A second one for the same advert is a unique violation (23505).
 */
export async function insertApplication(
  user: User,
  data: NewApplication,
  trx: TransactionClientContract
) {
  const application = await Application.create(
    {
      jobId: data.jobId,
      candidateId: user.id,
      candidateName: user.fullName,
      candidateEmail: user.email,
      candidatePhone: data.phone,
      candidateHeadline: data.profile?.headline ?? null,
      profileSnapshot: makeSnapshot(await loadStructuredProfile(user.id, trx)),
      coverLetter: data.coverLetter,
      cvPath: data.cv?.key ?? null,
      cvName: data.cv?.name ?? null,
      preferences: data.preferences,
      status: 'new',
    },
    { client: trx }
  )
  await ApplicationStatusChange.create(
    { applicationId: application.id, fromStatus: null, toStatus: 'new', changedById: user.id },
    { client: trx }
  )
  for (const answer of data.answers) {
    await ApplicationAnswer.create({ applicationId: application.id, ...answer }, { client: trx })
  }
  return application
}

/** Tells the team and the candidate. `job` needs its company. */
export async function announceApplication(applicationId: number, job: Job, user: User) {
  const team = await teamEmails(job.companyId)
  if (team.length) {
    await mail.sendLater(new NewApplicationNotification(team, job, applicationId))
  }
  await mail.sendLater(
    new ApplicationReceivedNotification(user.email, {
      name: user.fullName,
      job: job.title,
      company: job.company.name,
      applicationId,
    })
  )
}

export async function teamEmails(companyId: number) {
  const team = await User.query()
    .whereIn('id', (q) =>
      q.from('company_members').where('company_id', companyId).select('user_id')
    )
    .select('email')
  return team.map((member) => member.email)
}
