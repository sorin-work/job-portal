import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import logger from '@adonisjs/core/services/logger'
import Job from '#models/job'
import JobAlert from '#models/job_alert'
import JobAlertDigest from '#mails/job_alert_digest'
import { dueAfter } from '#domain/alerts'
import { parseJobSearch } from '#domain/job_search'
import { applyJobSearch } from '#services/job_search_service'

const PER_EMAIL = 20
const BATCH = 200

/** What the digest shows and needs for links. Whole adverts with their texts are most of the work. */
const SHOWN = ['id', 'companyId', 'title', 'slug', 'client', 'location'] as const
const PAY = ['salaryMin', 'salaryMax', 'salaryCurrency', 'salaryPeriod'] as const

/**
 * New adverts for one alert at `now`: published since the last email (or since
 * the alert was made), matching its search. Not those of a moment later, or
 * the next email would have them again.
 */
export async function newJobsFor(alert: JobAlert, now: DateTime = DateTime.now()) {
  const search = parseJobSearch(Object.fromEntries(new URLSearchParams(alert.query)))
  const since = alert.lastSentAt ?? alert.createdAt
  const jobs = await applyJobSearch(Job.query(), { ...search, sort: 'newest' })
    .where('jobs.published_at', '>', since.toJSDate())
    .where('jobs.published_at', '<=', now.toJSDate())
    .select(...SHOWN, ...PAY)
    .preload('company', (company) => company.select('id', 'name'))
    .limit(PER_EMAIL + 1)
  return { jobs: jobs.slice(0, PER_EMAIL), more: jobs.length > PER_EMAIL }
}

/** `isDue` of app/domain/alerts.ts for the database. A test holds the two together. */
function due(now: DateTime): [string, any[]] {
  return [
    `(last_sent_at IS NULL
      OR last_sent_at <= CASE frequency WHEN 'weekly' THEN ?::timestamptz ELSE ?::timestamptz END)`,
    [dueAfter('weekly', now).toJSDate(), dueAfter('daily', now).toJSDate()],
  ]
}

/** The next alerts that are due, by id, after the one with the id `after`. */
export function dueAlerts(now: DateTime, after = 0) {
  return JobAlert.query()
    .where('id', '>', after)
    .whereRaw(...due(now))
    .whereHas('user', (q) => q.whereNotNull('email_verified_at'))
    .preload('user')
    .orderBy('id')
    .limit(BATCH)
}

/**
 * Queues the emails of the alerts that are due. An alert without new jobs
 * sends nothing but still counts as sent, so the next run looks at a fresh
 * window. One that fails stays due; the others are gone through by id, so it
 * holds nobody up and is tried once a round. Stops after the alert it is at
 * when the signal says so: the rest is still due in the next round.
 */
export async function sendDueAlerts(now: DateTime = DateTime.now(), signal?: AbortSignal) {
  let sent = 0
  for (let after = 0; ;) {
    const batch = await dueAlerts(now, after)
    if (!batch.length) return sent
    after = batch.at(-1)!.id
    for (const alert of batch) {
      if (signal?.aborted) return sent
      try {
        if (await sendOne(alert, now)) sent++
      } catch (error) {
        logger.error({ err: error, alertId: alert.id }, 'job alert failed')
      }
    }
  }
}

async function sendOne(alert: JobAlert, now: DateTime) {
  const { jobs, more } = await newJobsFor(alert, now)
  // The window moves with the email, or neither does. Whoever comes second
  // here, such as another scheduler, finds that it has moved.
  return db.transaction(async (trx) => {
    const moved = await trx
      .from('job_alerts')
      .where('id', alert.id)
      .whereRaw(...due(now))
      .update({ last_sent_at: now.toJSDate() }, ['id'])
    if (!moved.length || !jobs.length) return false
    await mail.sendLater(new JobAlertDigest(alert, alert.user.email, jobs, more), { client: trx })
    return true
  })
}
