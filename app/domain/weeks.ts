/**
 * Calendar weeks for timesheets. Days are plain dates ("2027-03-01") and
 * weeks run from Monday to Sunday as in ISO 8601, so a week may belong to two
 * months or two years; it is named by its Monday. Nothing here adds up
 * hours of the clock: a day of 23 or 25 hours is a day like any other. A time
 * zone matters in one place only, the question which day it is.
 */

const DAY = 86_400_000

const toTime = (day: string) => Date.parse(`${day}T00:00:00Z`)
const toDay = (time: number) => new Date(time).toISOString().slice(0, 10)

export function addDays(day: string, days: number) {
  return toDay(toTime(day) + days * DAY)
}

/** 1 for Monday to 7 for Sunday. */
export function weekday(day: string) {
  return new Date(toTime(day)).getUTCDay() || 7
}

export function mondayOf(day: string) {
  return addDays(day, 1 - weekday(day))
}

export function sundayOf(day: string) {
  return addDays(mondayOf(day), 6)
}

/** The seven days of the week that starts on this Monday. */
export function weekDays(monday: string) {
  return [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(monday, n))
}

/** The Mondays of all weeks that have a day between the two, newest first. */
export function weeksBetween(from: string, until: string) {
  const mondays: string[] = []
  for (let monday = mondayOf(until); monday >= mondayOf(from); monday = addDays(monday, -7)) {
    mondays.push(monday)
  }
  return mondays
}

/** What calendar and clock on the wall say in a time zone. */
export function localTime(zone: string, now: Date = new Date()): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)!.value
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) }
}

/** ISO week number with the year it counts for: 2027-01-01 is in week 53 of 2026. */
export function weekNumber(day: string) {
  // The Thursday decides to which year a week belongs.
  const thursday = addDays(mondayOf(day), 3)
  const year = Number(thursday.slice(0, 4))
  const days = (toTime(thursday) - toTime(`${year}-01-01`)) / DAY
  return { year, week: Math.floor(days / 7) + 1 }
}

const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(toTime(day))

/** "8 to 14 March 2027", "28 December 2026 to 3 January 2027" */
export function formatWeek(monday: string) {
  const sunday = addDays(monday, 6)
  const start = format(monday, {
    day: 'numeric',
    ...(monday.slice(0, 7) !== sunday.slice(0, 7) && { month: 'long' }),
    ...(monday.slice(0, 4) !== sunday.slice(0, 4) && { year: 'numeric' }),
  })
  return `${start} to ${format(sunday, { day: 'numeric', month: 'long', year: 'numeric' })}`
}

/** "Monday 8 March" */
export function formatDay(day: string) {
  return format(day, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')
}
