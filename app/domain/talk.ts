import { isCalendarDate, isTimeZone } from './availability.js'
import { formatOffset, isClockTime, momentsAt } from './local_time.js'

/**
 * A talk with a person: the team offers times, the applicant picks one.
 * Shared by the pages and the server.
 */

export const TALK_MINUTES = [15, 20, 30, 45, 60, 90, 120] as const
export const TALK_MINUTES_DEFAULT = 30

export const TALK_LIMITS = {
  /** Times on offer for one talk. */
  times: 20,
  /** Who takes part for the company. */
  people: 8,
  /** Governments change summer time at short notice; further ahead is a guess. */
  daysAhead: 180,
  /** A time is not offered or picked any more this long before it starts. */
  leadMinutes: 60,
  message: 1000,
  note: 1000,
} as const

/** The reminder goes out this long before. */
export const TALK_REMINDER_HOURS = 24

/* ------------------------------------------------------------- the state */

/** As stored. `done` is a booked one that made room for the next. */
export type TalkStatus = 'open' | 'booked' | 'cancelled' | 'done'

/**
 * - `candidate`, `team`: somebody cancelled
 * - `closed`: the application was withdrawn, rejected or filled
 * - `left`: nobody who was to take part works for the company any more
 */
export type TalkEnd = 'candidate' | 'team' | 'closed' | 'left'

/** As the pages show it: a booked talk is over once its time has passed. */
export type TalkState = 'open' | 'booked' | 'over' | 'cancelled'

export function talkState(
  talk: { status: TalkStatus; endsAt: Date | null; applicationActive: boolean },
  now: Date
): TalkState {
  if (talk.status === 'cancelled') return 'cancelled'
  if (talk.status === 'done') return 'over'
  if (talk.status === 'booked') return talk.endsAt! <= now ? 'over' : 'booked'
  return talk.applicationActive ? 'open' : 'cancelled'
}

/** Whether a time is far enough ahead to be offered or picked. */
export function isAhead(startsAt: Date, now: Date) {
  return startsAt.getTime() - now.getTime() >= TALK_LIMITS.leadMinutes * 60_000
}

/* ------------------------------------------------------- times as typed */

/** `turn` is for the hour that comes twice when summer time ends. */
export type TypedTime = { date: string; time: string; turn?: 'first' | 'second' | null }

/** The moment a typed time means, or what is wrong with it in words. */
export function readTime(
  typed: TypedTime,
  zone: string,
  now: Date
): { at: Date } | { problem: string; twice?: [string, string] } {
  if (!isTimeZone(zone)) return { problem: 'Choose a time zone from the list.' }
  if (!isCalendarDate(typed.date) || !isClockTime(typed.time)) {
    return { problem: 'Enter a day and a time.' }
  }
  const moments = momentsAt(typed.date, typed.time, zone)
  if (moments.length === 0) {
    return {
      problem: `The clocks go forward that night, so there is no ${typed.time} on this day.`,
    }
  }
  let at = moments[0]
  if (moments.length === 2) {
    if (!typed.turn) {
      return {
        problem: `The clocks go back that night, so ${typed.time} comes twice. Choose which one you mean.`,
        twice: [formatOffset(moments[0], zone), formatOffset(moments[1], zone)],
      }
    }
    if (typed.turn === 'second') at = moments[1]
  }
  if (!isAhead(at, now)) {
    return { problem: 'Choose a time that is at least an hour from now.' }
  }
  if (at.getTime() - now.getTime() > TALK_LIMITS.daysAhead * 86_400_000) {
    return { problem: `Choose a time within the next ${TALK_LIMITS.daysAhead} days.` }
  }
  return { at }
}

/** All rows of the form: the moments without repetitions, and the problems by row. */
export function readTimes(typed: TypedTime[], zone: string, now: Date) {
  const problems = new Map<number, string>()
  const moments = new Map<number, Date>()
  typed.forEach((row, index) => {
    const result = readTime(row, zone, now)
    if ('at' in result) moments.set(result.at.getTime(), result.at)
    else problems.set(index, result.problem)
  })
  return {
    times: [...moments.values()].sort((a, b) => a.getTime() - b.getTime()),
    problems,
  }
}

/* ------------------------------------------------------------- the place */

export const TALK_PLACES = {
  link: 'Video call',
  phone: 'By phone',
  address: 'In person',
} as const

export type TalkPlace = keyof typeof TALK_PLACES

export const TALK_PLACE_MAX = 500

/**
 * The place as it is stored: one line without control characters. A meeting
 * link is somebody's text and gets opened by others, so it has to be a plain
 * https address.
 */
export function readPlace(kind: TalkPlace, typed: string): { place: string } | { problem: string } {
  const text = typed.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
  if (text.length > TALK_PLACE_MAX) {
    return { problem: `Use at most ${TALK_PLACE_MAX} characters.` }
  }
  if (kind === 'link') {
    const link = meetingLink(text)
    return link
      ? { place: link }
      : { problem: 'Enter the whole link to the meeting. It has to start with https://' }
  }
  if (kind === 'phone') {
    const digits = text.replace(/\D/g, '')
    return /^\+?[\d ()./-]+$/.test(text) && digits.length >= 5 && digits.length <= 20
      ? { place: text }
      : { problem: 'Enter a phone number, best with the country in front, such as +49.' }
  }
  return text.length >= 5 ? { place: text } : { problem: 'Enter the address.' }
}

function meetingLink(text: string): string | null {
  if (!/^https:\/\/[^\s/]/i.test(text) || /[\s"<>\\]/.test(text)) return null
  try {
    const url = new URL(text)
    // "https://meet.example@elsewhere.example" leads to elsewhere.example.
    if (url.protocol !== 'https:' || url.username || url.password) return null
    return url.hostname.includes('.') && url.href.length <= TALK_PLACE_MAX ? url.href : null
  } catch {
    return null
  }
}

/** For the calendar and the emails. */
export function describePlace(kind: TalkPlace, place: string) {
  return kind === 'phone' ? `Phone: ${place}` : place
}

/** What somebody reads before picking. The link and the number come with the booking. */
export function placeBefore(kind: TalkPlace, place: string) {
  if (kind === 'link') return 'A video call. You get the link when you have picked a time.'
  if (kind === 'phone') return 'By phone. You get the number to call when you have picked a time.'
  return `In person: ${place}`
}

/** "Dana, Ravi and Mia" */
export function listNames(names: string[]) {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
