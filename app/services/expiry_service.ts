import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import AdvertEndingNotification from '#mails/advert_ending_notification'
import { mailAddressesOf } from '#services/company_people'

/**
 * Marks published adverts whose run has ended as expired. Search already
 * hides them by date, so this is about the employer's view and the status
 * shown on the advert; running it late does no harm.
 */
export async function expireJobs(now = DateTime.now()) {
  const rows = await db
    .from('jobs')
    .where('status', 'published')
    .where('expires_at', '<=', now.toJSDate())
    .update({ status: 'expired', updated_at: now.toJSDate() }, ['id'])
  return rows.length
}

/**
 * Three days before an advert ends, its company gets one email. The flag is
 * cleared when the advert is published again, so every run gets its own
 * reminder.
 */
export async function remindEndingJobs(now = DateTime.now()) {
  const soon = now.plus({ days: 3 }).toJSDate()
  const jobs = await db
    .from('jobs')
    .join('companies', 'companies.id', 'jobs.company_id')
    .where('jobs.status', 'published')
    .whereNull('jobs.hidden_at')
    .whereNull('jobs.reminder_sent_at')
    .whereNull('companies.suspended_at')
    .where('jobs.expires_at', '>', now.toJSDate())
    .where('jobs.expires_at', '<=', soon)
    .select('jobs.id', 'jobs.title', 'jobs.company_id', 'jobs.expires_at')

  for (const job of jobs) {
    const team = await mailAddressesOf(job.company_id, 'adverts', { jobId: job.id })
    const applicants = await db
      .from('applications')
      .where('job_id', job.id)
      .count('* as total')
      .first()
    const reminding = db.transaction(async (trx) => {
      const claimed = await trx
        .from('jobs')
        .where('id', job.id)
        .whereNull('reminder_sent_at')
        .update({ reminder_sent_at: now.toJSDate() }, ['id'])
      // Another scheduler was faster.
      if (!claimed.length || !team.length) return
      await mail.sendLater(
        new AdvertEndingNotification(team, {
          id: job.id,
          title: job.title,
          endsOn: DateTime.fromJSDate(job.expires_at).toFormat('d LLLL yyyy'),
          applicants: Number(applicants?.total ?? 0),
        }),
        { client: trx }
      )
    })
    await reminding.catch((error) =>
      logger.error({ err: error, job: job.id }, 'could not remind of an advert')
    )
  }
  return jobs.length
}
