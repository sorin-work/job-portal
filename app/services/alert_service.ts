import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import logger from '@adonisjs/core/services/logger'
import Job from '#models/job'
import JobAlert from '#models/job_alert'
import JobAlertDigest from '#mails/job_alert_digest'
import { isDue } from '#domain/alerts'
import { parseJobSearch } from '#domain/job_search'
import { applyJobSearch } from '#services/job_search_service'

const PER_EMAIL = 20

/**
 * New adverts for one alert: published since the last email (or since the
 * alert was made), matching its search.
 */
export async function newJobsFor(alert: JobAlert) {
  const search = parseJobSearch(Object.fromEntries(new URLSearchParams(alert.query)))
  const since = alert.lastSentAt ?? alert.createdAt
  const jobs = await applyJobSearch(Job.query(), { ...search, sort: 'newest' })
    .where('jobs.published_at', '>', since.toJSDate())
    .preload('company')
    .limit(PER_EMAIL + 1)
  return { jobs: jobs.slice(0, PER_EMAIL), more: jobs.length > PER_EMAIL }
}

/**
 * Queues the emails of the alerts that are due. An alert without new jobs
 * sends nothing but still counts as sent, so the next run looks at a fresh
 * window. Runs one alert at a time; with many thousands of alerts this wants
 * batching (see the roadmap).
 */
export async function sendDueAlerts(now = DateTime.now()) {
  const alerts = await JobAlert.query()
    .preload('user')
    .whereHas('user', (q) => q.whereNotNull('email_verified_at'))
  let sent = 0

  for (const alert of alerts) {
    if (!isDue(alert.frequency, alert.lastSentAt, now)) continue
    try {
      const { jobs, more } = await newJobsFor(alert)
      // The window moves with the email, or neither does. Whoever comes second
      // here, such as another scheduler, finds that it has moved.
      const queued = await db.transaction(async (trx) => {
        const row = await trx.from('job_alerts').where('id', alert.id).forUpdate().first()
        const lastSentAt = row?.last_sent_at ? DateTime.fromJSDate(row.last_sent_at) : null
        if (!row || !isDue(alert.frequency, lastSentAt, now)) return false
        if (jobs.length) {
          await mail.sendLater(new JobAlertDigest(alert, alert.user.email, jobs, more), {
            client: trx,
          })
        }
        await trx.from('job_alerts').where('id', alert.id).update({ last_sent_at: now.toJSDate() })
        return jobs.length > 0
      })
      if (queued) sent++
    } catch (error) {
      logger.error({ err: error, alertId: alert.id }, 'job alert failed')
    }
  }
  return sent
}
