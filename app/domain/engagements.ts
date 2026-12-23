import { formatCalendarDate } from './availability.js'
import { parseHours } from './hourly_pay.js'
import { addDays, localTime, mondayOf, weekDays } from './weeks.js'

/**
 * Work after the hire: an engagement with its rate and dates, and a timesheet
 * for each of its weeks. Dates are the contractor's: a week ends when Sunday
 * ends where they are.
 */

export const TITLE_MAX = 140
export const NOTE_MAX = 500
export const REASON_MAX = 1000
/** Hours, like the preferences of candidates. */
export const WEEKLY_LIMIT = { min: 1, max: 80 } as const
/** An engagement that began before somebody got round to entering it. */
export const START_BACK_DAYS = 366

export type EngagementDates = { startsOn: string; endsOn: string | null }

export type EngagementState = 'upcoming' | 'active' | 'ended'

export const ENGAGEMENT_LABELS: Record<EngagementState, string> = {
  upcoming: 'Not started',
  active: 'Running',
  ended: 'Ended',
}

export function engagementState(dates: EngagementDates, today: string): EngagementState {
  if (today < dates.startsOn) return 'upcoming'
  return dates.endsOn !== null && today > dates.endsOn ? 'ended' : 'active'
}

/** Whether two engagements have a day in common. */
export function overlaps(a: EngagementDates, b: EngagementDates) {
  return (
    (b.endsOn === null || a.startsOn <= b.endsOn) && (a.endsOn === null || b.startsOn <= a.endsOn)
  )
}

/** The days of a week that belong to the engagement; it may start or end on a Wednesday. */
export function daysOf(dates: EngagementDates, monday: string) {
  return weekDays(monday).filter(
    (day) => day >= dates.startsOn && (dates.endsOn === null || day <= dates.endsOn)
  )
}

/* ------------------------------------------------------------------ rates */

/** A rate counts from its day until the next one begins. */
export type RateFrom = { from: string; rate: number }

export function rateOn(rates: RateFrom[], day: string): number {
  const sorted = [...rates].sort((a, b) => (a.from < b.from ? -1 : 1))
  const row = sorted.filter(({ from }) => from <= day).at(-1) ?? sorted[0]
  if (!row) throw new Error('an engagement without a rate')
  return row.rate
}

/**
 * Why a rate cannot start on that day, or null. `approvedUntil` is the Sunday
 * of the latest approved week: up to there the money is settled. Nobody finds
 * that work they have done already is worth less than when they did it, so a
 * lower rate starts tomorrow at the earliest.
 */
export function rateChangeProblem(options: {
  dates: EngagementDates
  rates: RateFrom[]
  change: RateFrom
  today: string
  approvedUntil: string | null
}): string | null {
  const { dates, rates, change, today, approvedUntil } = options
  if (change.from < dates.startsOn || (dates.endsOn !== null && change.from > dates.endsOn)) {
    return 'Choose a day within the engagement.'
  }
  if (approvedUntil !== null && change.from <= approvedUntil) {
    return `Weeks up to ${formatCalendarDate(approvedUntil)} are approved and keep their rate. Choose ${formatCalendarDate(addDays(approvedUntil, 1))} or later.`
  }
  if (change.from <= today) {
    const worked = [change.from, ...rates.map(({ from }) => from)].filter(
      (day) => day >= change.from && day <= today
    )
    if (worked.some((day) => rateOn(rates, day) > change.rate)) {
      return 'A lower rate can only start in the future, not for days that have been worked already.'
    }
  }
  if (rateOn(rates, change.from) === change.rate && !rates.some(({ from }) => from > change.from)) {
    return 'That is the rate already.'
  }
  return null
}

/** The new rate counts from its day on, instead of anything planned for later. */
export function changeRate(rates: RateFrom[], change: RateFrom): RateFrom[] {
  return [...rates.filter(({ from }) => from < change.from), change]
}

/* ------------------------------------------------------------------ weeks */

export type TimesheetStatus = 'draft' | 'submitted' | 'returned' | 'approved'

export const TIMESHEET_LABELS: Record<TimesheetStatus, string> = {
  draft: 'Not submitted',
  submitted: 'Waiting for approval',
  returned: 'Sent back',
  approved: 'Approved',
}

/** Submitted hours are taken back first, so nobody approves what is being changed. */
export function canEdit(status: TimesheetStatus) {
  return status === 'draft' || status === 'returned'
}

/**
 * A week can be handed in from Friday on, or on the last day of an engagement
 * that ends earlier. Before that an approval would lock days still to come.
 */
export function submitFrom(dates: EngagementDates, monday: string): string | null {
  const days = daysOf(dates, monday)
  if (!days.length) return null
  const friday = addDays(monday, 4)
  const last = days.at(-1)!
  const day = last < friday ? last : friday
  return day < days[0] ? days[0] : day
}

/** How many minutes a week is above the limit. The limit is not cut for a short week. */
export function overLimit(minutes: number, limit: number) {
  return Math.max(0, minutes - limit)
}

export type TypedDay = { day: string; time: string; note: string }
export type WorkedDay = { day: string; minutes: number; note: string | null }

/**
 * Reads what was typed into a week. Errors are keyed like the fields of the
 * form. Days without time are left out.
 */
export function readWeek(
  typed: TypedDay[],
  options: { dates: EngagementDates; monday: string; today: string }
): { days: WorkedDay[]; errors: Record<string, string> } {
  const allowed = new Set(daysOf(options.dates, options.monday))
  const errors: Record<string, string> = {}
  const days = new Map<string, WorkedDay>()
  typed.forEach((row, index) => {
    const minutes = parseHours(row.time)
    const note = row.note.trim() || null
    if (minutes === undefined) {
      errors[`days.${index}.time`] = 'Write the time like 7:30 or 7.5, up to 24 hours.'
    } else if (note && note.length > NOTE_MAX) {
      errors[`days.${index}.note`] = `At most ${NOTE_MAX} characters.`
    } else if (!minutes && note) {
      errors[`days.${index}.time`] = 'There is a note but no time.'
    } else if (minutes) {
      if (!allowed.has(row.day)) {
        errors[`days.${index}.time`] = 'This day is not part of the engagement.'
      } else if (row.day > options.today) {
        errors[`days.${index}.time`] = 'This day has not come yet.'
      } else if (days.has(row.day)) {
        errors[`days.${index}.time`] = 'This day is there twice.'
      } else {
        days.set(row.day, { day: row.day, minutes, note })
      }
    }
  })
  return { days: [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1)), errors }
}

/* ------------------------------------------------------------ corrections */

/** Minutes per day of all approved sheets of a week put together. */
export function sumDays(sheets: Array<Array<{ day: string; minutes: number }>>) {
  const sum = new Map<string, number>()
  for (const { day, minutes } of sheets.flat()) sum.set(day, (sum.get(day) ?? 0) + minutes)
  return sum
}

/**
 * An approved week is never edited. What was wrong goes into a sheet of its
 * own that holds the difference, such as "-1:30 on Tuesday", and is approved like
 * any other.
 */
export function differences(approved: Map<string, number>, wanted: WorkedDay[]): WorkedDay[] {
  const target = new Map(wanted.map(({ day, minutes }) => [day, minutes]))
  return [...new Set([...approved.keys(), ...target.keys()])]
    .sort()
    .map((day) => ({
      day,
      minutes: (target.get(day) ?? 0) - (approved.get(day) ?? 0),
      note: null,
    }))
    .filter(({ minutes }) => minutes !== 0)
}

/* --------------------------------------------------------------- reminder */

/**
 * The week a reminder is due for: last week, from nine on Monday where the
 * contractor is. Tuesday counts as well, for a scheduler that was away; later
 * it stays quiet. Null when the engagement had no day in it. Public holidays
 * are not known here.
 */
export function weekToRemindOf(
  engagement: EngagementDates & { timeZone: string },
  now: Date
): string | null {
  const { day, hour } = localTime(engagement.timeZone, now)
  const monday = mondayOf(day)
  if (day > addDays(monday, 1) || (day === monday && hour < 9)) return null
  const last = addDays(monday, -7)
  return daysOf(engagement, last).length ? last : null
}

/**
 * Why an engagement cannot end on that day, or null. No day after today has
 * any time yet, so an end from today on never cuts off work.
 */
export function endProblem(options: {
  startsOn: string
  endsOn: string
  today: string
  lastWorked: string | null
}): string | null {
  const { startsOn, endsOn, today, lastWorked } = options
  if (endsOn < startsOn) return 'The end is before the start.'
  if (endsOn < today) return 'Choose today or a later day.'
  if (lastWorked !== null && endsOn < lastWorked) {
    return `There is time entered on ${formatCalendarDate(lastWorked)}. Choose that day or a later one.`
  }
  return null
}
