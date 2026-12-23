import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import type Job from '#models/job'
import InterviewUpdateNotification, {
  type InterviewUpdate,
} from '#mails/interview_update_notification'
import NewApplicationNotification from '#mails/new_application_notification'
import { tellChannels } from '#services/chat_news'
import { mailAddressesOf } from '#services/company_people'

/**
 * News a whole company waits for: a new application, and what became of a
 * written interview. They pass through here and nowhere else, whatever tells
 * people about them.
 */
export type CompanyNews =
  | { what: 'application_received' }
  /** `person`: the applicant would rather talk to somebody. */
  | { what: 'interview'; event: InterviewUpdate }

export type NewsSubject = { applicationId: number; job: Job }

/**
 * Belongs into the transaction of the event: nobody hears of what was rolled
 * back, and nothing that happened goes untold. So nothing slow may happen in
 * here, only database work and adding jobs.
 */
export async function tellCompany(
  news: CompanyNews,
  applicationId: number,
  trx: TransactionClientContract
) {
  const application = await Application.query({ client: trx })
    .where('id', applicationId)
    .preload('job')
    .firstOrFail()
  await tellPeople(news, { applicationId, job: application.job }, trx)
  await tellChannels(news, { applicationId, job: application.job }, trx)
}

/** By email and at the bell. The queue asks what each of them has chosen. */
async function tellPeople(
  news: CompanyNews,
  { applicationId, job }: NewsSubject,
  trx: TransactionClientContract
) {
  const topic = news.what === 'interview' ? 'interviews' : 'applications'
  const team = await mailAddressesOf(job.companyId, topic, { about: { applicationId }, trx })
  if (!team.length) return
  const message =
    news.what === 'interview'
      ? new InterviewUpdateNotification(team, job.title, applicationId, news.event)
      : new NewApplicationNotification(team, job, applicationId)
  await mail.sendLater(message, { client: trx })
}
