import { DateTime } from 'luxon'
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
 * Sends the alerts that are due. An alert without new jobs sends nothing
 * but still counts as sent, so the next run looks at a fresh window. Runs
 * one alert at a time; with many thousands of alerts this wants batching
 * and a queue (see the roadmap).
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
      if (jobs.length) {
        await mail.send(new JobAlertDigest(alert, alert.user.email, jobs, more))
        sent++
      }
      alert.lastSentAt = now
      await alert.save()
    } catch (error) {
      logger.error({ err: error, alertId: alert.id }, 'job alert failed')
    }
  }
  return sent
}
