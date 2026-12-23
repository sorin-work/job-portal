/**
 * The rules of the scheduler that need no database. How it works as a whole
 * is in docs/scheduler.md.
 */

/** A task that takes longer than this has its lock taken away, unless it asks for more. */
export const RUN_MINUTES = 30

/** From here on the log says how long a task took. */
export const SLOW_SECONDS = 60

/**
 * How often one process starts a task whose earlier runs have not come back.
 * Nothing can end those, and each may keep a connection to the database.
 */
export const HANGING_MAX = 3

const QUIET_MINUTES = 60

/** True when no round has ended for an hour, or for two rounds where they are further apart. */
export function isQuiet(endedAt: Date | null, everyMinutes: number, now: Date): boolean {
  if (!endedAt) return true
  const minutes = (now.getTime() - endedAt.getTime()) / 60_000
  return minutes > Math.max(QUIET_MINUTES, 2 * everyMinutes)
}

const counted = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'} ago`

/** "4 minutes ago". A clock that jumps back does not make it the future. */
export function agoText(then: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000)
  if (minutes < 1) return 'less than a minute ago'
  if (minutes < 120) return counted(minutes, 'minute')
  if (minutes < 48 * 60) return counted(Math.floor(minutes / 60), 'hour')
  return counted(Math.floor(minutes / (24 * 60)), 'day')
}
