import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import TimeChoice from '#models/time_choice'
import {
  breakSecondsLeft,
  isOnBreak,
  moreTimeFrom,
  unusedBreakSeconds,
  type Breaks,
  type MoreTime,
} from '#domain/adjustments'

/**
 * More time and breaks, on the side of the database. How much more is in
 * timeFor (app/domain/adjustments.ts). Nothing here is logged, counted or
 * told to a company, see docs/adjustments.md.
 */

/** What somebody chose for every time. */
export async function standingChoice(userId: number): Promise<MoreTime> {
  const standing = await TimeChoice.find(userId)
  return standing?.moreTime ?? 'none'
}

export async function rememberChoice(userId: number, choice: MoreTime): Promise<void> {
  if (choice === 'none') {
    await TimeChoice.query().where('user_id', userId).delete()
    return
  }
  // One statement, for two clicks at once.
  await db.rawQuery(
    `insert into time_choices (user_id, more_time) values (?, ?)
     on conflict (user_id) do update set more_time = excluded.more_time`,
    [userId, choice]
  )
}

/**
 * What holds for the start that was just clicked: the choice on the page, or
 * the one for every time when the page said nothing. The tick "every time"
 * is changed along with it.
 */
export async function choiceAtStart(
  userId: number,
  sent: { moreTime?: unknown; always?: unknown }
): Promise<MoreTime> {
  const choice = moreTimeFrom(sent.moreTime)
  if (choice === null) return standingChoice(userId)
  if (typeof sent.always === 'boolean') await rememberChoice(userId, sent.always ? choice : 'none')
  return choice
}

/* ---------------------------------------------------------------- breaks */

/** The columns of an exercise and of a skill test. */
type WithBreaks = { breakUntil: DateTime | null; breakSecondsUsed: number }

export const breaksOf = (row: WithBreaks): Breaks => ({
  breakUntil: row.breakUntil?.toJSDate() ?? null,
  breakSecondsUsed: row.breakSecondsUsed,
})

export const onBreak = (row: WithBreaks, now = new Date()) => isOnBreak(breaksOf(row), now)

/**
 * All that is left is booked at once and given back on return, so a page that
 * is closed during a break needs nobody to end it. Null when none is left.
 */
export function beginBreak(row: WithBreaks, minutes: number, now = DateTime.now()) {
  const seconds = breakSecondsLeft(minutes, breaksOf(row))
  if (!seconds) return null
  row.breakUntil = now.plus({ seconds })
  row.breakSecondsUsed += seconds
  return { seconds, until: row.breakUntil }
}

/** The seconds that were not used. */
export function endBreak(row: WithBreaks, now = new Date()): number {
  const unused = unusedBreakSeconds(breaksOf(row), now)
  row.breakSecondsUsed -= unused
  row.breakUntil = null
  return unused
}

export function forgetBreaks(row: WithBreaks) {
  row.breakUntil = null
  row.breakSecondsUsed = 0
}
