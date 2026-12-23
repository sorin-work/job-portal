import { DateTime } from 'luxon'
import { EMPLOYMENT_TYPES, REMOTE_POLICIES, SENIORITIES } from './job_options.js'
import type { JobSearch } from './job_search.js'

export type AlertFrequency = 'daily' | 'weekly'

export const MAX_ALERTS_PER_USER = 10

const HOURS: Record<AlertFrequency, number> = { daily: 24, weekly: 7 * 24 }

/**
 * An alert is due a day (or a week) after the last email, with an hour of
 * slack so a scheduler that runs every 15 minutes does not drift a little
 * later every day. In hours, so that it is the same in every time zone and
 * when the clocks change.
 *
 * This is the latest last email after which the next one is due at `now`. The
 * scheduler asks the database with it, in alert_service.ts.
 */
export function dueAfter(frequency: AlertFrequency, now: DateTime) {
  return now.minus({ hours: HOURS[frequency] - 1 })
}

export function isDue(frequency: AlertFrequency, lastSentAt: DateTime | null, now: DateTime) {
  return !lastSentAt || lastSentAt <= dueAfter(frequency, now)
}

/**
 * A short, readable name for a search, used as the default alert name and in
 * the email subject: "“data engineer”, remote, senior, in Berlin".
 */
export function describeSearch(search: JobSearch): string {
  const parts: string[] = []
  if (search.q) parts.push(`“${search.q}”`)
  if (search.tag) parts.push(`tagged ${search.tag}`)
  parts.push(...search.remote.map((key) => REMOTE_POLICIES[key].toLowerCase()))
  parts.push(...search.type.map((key) => EMPLOYMENT_TYPES[key].toLowerCase()))
  parts.push(...search.seniority.map((key) => SENIORITIES[key].toLowerCase()))
  if (search.location) parts.push(`in ${search.location}`)
  if (search.salaryMin) parts.push(`from ${search.salaryMin} ${search.currency ?? 'EUR'}`)
  return parts.length ? parts.join(', ') : 'All new jobs'
}
