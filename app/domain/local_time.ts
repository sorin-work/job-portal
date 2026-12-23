import { offsetAt } from './availability.js'

/**
 * Between what somebody types ("Tuesday, 10:00, Berlin") and the moment it
 * means. Shared by the form and the server, so both say the same about the
 * two nights a year on which that is not obvious.
 */

const DAY = 86_400_000

/** "09:30" */
export function isClockTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

/**
 * The moments at which the clocks in a zone show this date and time, in
 * order. One as a rule; none in the hour that is skipped when summer time
 * starts, and two in the hour that comes twice when it ends.
 */
export function momentsAt(date: string, time: string, zone: string): Date[] {
  const wall = Date.parse(`${date}T${time}:00Z`)
  // The offsets before and after a change that is anywhere near.
  const offsets = new Set([offsetAt(wall - DAY, zone), offsetAt(wall + DAY, zone)])
  return [...offsets]
    .map((offset) => wall - offset)
    .filter((instant) => offsetAt(instant, zone) === wall - instant)
    .sort((a, b) => a - b)
    .map((instant) => new Date(instant))
}

/** The calendar day it is in a zone, "2027-03-01". */
export function dayIn(zone: string, at: Date): string {
  return new Date(at.getTime() + offsetAt(at.getTime(), zone)).toISOString().slice(0, 10)
}

export function formatDay(at: Date, zone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(at)
}

export function formatTime(at: Date, zone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at)
}

/** "GMT+2". What tells the first 02:30 from the second. */
export function formatOffset(at: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    timeZoneName: 'shortOffset',
  }).formatToParts(at)
  return parts.find((part) => part.type === 'timeZoneName')!.value
}

/** "Europe/Lisbon (GMT+1)": no time is shown without the zone it is in. */
export function formatZone(at: Date, zone: string) {
  return `${zone.replace(/_/g, ' ')} (${formatOffset(at, zone)})`
}

/** "10:00 to 10:30", with the offsets if the clocks change in between. */
export function formatSpan(from: Date, to: Date, zone: string) {
  const [first, last] = [formatOffset(from, zone), formatOffset(to, zone)]
  const changes = first !== last
  return changes
    ? `${formatTime(from, zone)} (${first}) to ${formatTime(to, zone)} (${last})`
    : `${formatTime(from, zone)} to ${formatTime(to, zone)}`
}

/** "Tuesday 2 March 2027, 10:00 to 10:30, Europe/Lisbon (GMT)" */
export function formatWhen(from: Date, to: Date, zone: string) {
  return `${formatDay(from, zone)}, ${formatSpan(from, to, zone)}, ${formatZone(from, zone)}`
}
