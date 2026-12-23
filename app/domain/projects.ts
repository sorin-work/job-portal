import { calendarDate, formatCalendarDate } from './availability.js'
import type { JobSkill, MatchJob } from './matching.js'
import type { ApplicationStatus } from '#models/application'
import { skillProblem } from './profile.js'
import { tagSlug } from './slug.js'

/**
 * Projects with several places. The company offers a place, the person says
 * yes or no, and only a yes takes one. When all are taken, a yes leads to
 * the waiting list. A place is an agreement to take part: no employment and
 * no contract.
 */

export const PROJECT_LIMITS = {
  places: 500,
  adverts: 20,
  skills: 8,
  description: 5000,
  reason: 500,
  /** People who are offered a place, or taken out, in one step. */
  selection: 200,
  /** Days to answer an offer: what the form starts with, and at most. */
  answerDays: 7,
  answerDaysMax: 30,
  /** Offers somebody may leave unanswered before there are no more. */
  unanswered: 2,
} as const

/** The same words wherever somebody could take a place for a job. */
export const NOT_A_CONTRACT =
  'A place in a project is not an employment and not a contract. Pay, hours and terms are agreed separately.'

export const PLACE_STATUSES = [
  'offered',
  'placed',
  'waiting',
  'declined',
  'ended',
  'left',
  'removed',
] as const
/**
 * - `offered`: waits for an answer
 * - `placed`: said yes and has a place
 * - `waiting`: said yes when all places were taken
 * - `declined`: said no
 * - `ended`: no answer, whatever the reason
 * - `left`: gave up the place or the spot on the list
 * - `removed`: the company took back the offer, the spot or the place
 */
export type PlaceStatus = (typeof PLACE_STATUSES)[number]

/** For the team. Why an offer got no answer is not said. */
export const TEAM_PLACE_LABELS: Record<PlaceStatus, string> = {
  offered: 'Waiting for an answer',
  placed: 'Has a place',
  waiting: 'On the waiting list',
  declined: 'Said no',
  ended: 'No answer',
  left: 'Left',
  removed: 'Taken out',
}

export const MY_PLACE_LABELS: Record<PlaceStatus, string> = {
  offered: 'Waiting for your answer',
  placed: 'You have a place',
  waiting: 'You are on the waiting list',
  declined: 'You said no',
  ended: 'Ended without an answer',
  left: 'You left',
  removed: 'Ended by the company',
}

const DAY = 86_400_000

/*
 * Days. Everybody reads a date in their own time zone, so a day counts until
 * it is over everywhere: at noon UTC of the next one.
 */

/** The moment a calendar day is over in every time zone. */
export function endOfDay(day: string): Date {
  return new Date(Date.parse(`${day}T12:00:00Z`) + DAY)
}

/** The day that ends at that moment. */
export function dayEndingAt(end: Date): string {
  return calendarDate(new Date(end.getTime() - DAY))
}

export function isDayOver(day: string, now: Date) {
  return endOfDay(day) <= now
}

export function addDays(day: string, days: number): string {
  return calendarDate(new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY))
}

export type Period = { startsOn: string; endsOn: string | null }

export function overlaps(a: Period, b: Period) {
  return (!b.endsOn || a.startsOn <= b.endsOn) && (!a.endsOn || b.startsOn <= a.endsOn)
}

/** "1 March 2027 to 30 June 2027", "from 1 March 2027". */
export function formatPeriod({ startsOn, endsOn }: Period) {
  return endsOn
    ? `${formatCalendarDate(startsOn)} to ${formatCalendarDate(endsOn)}`
    : `from ${formatCalendarDate(startsOn)}`
}

/*
 * The project.
 */

export type ProjectState = 'open' | 'closed' | 'over'

/** `over` is a project whose last day has passed. Neither takes anybody. */
export function projectState(
  project: { closed: boolean; endsOn: string | null },
  now: Date
): ProjectState {
  if (project.closed) return 'closed'
  return project.endsOn && isDayOver(project.endsOn, now) ? 'over' : 'open'
}

export const PROJECT_STATE_LABELS: Record<ProjectState, string> = {
  open: 'Open',
  closed: 'Closed',
  over: 'Over',
}

/**
 * What a project asks for, in the shape of an advert, so that `matchScore`
 * compares it. A project says nothing about seniority, so years of work do
 * not count beyond those asked for a skill, and location never carries points.
 */
export function projectAsks(skills: JobSkill[]): MatchJob {
  return { skills, seniority: 'junior', remotePolicy: 'onsite', location: null }
}

export type AskedSkill = { tag: string; required: boolean; minYears?: number }

/** The form's tags and requirements, each skill once and the required ones first. */
export function projectSkills(tags: string[], requirements: AskedSkill[]): JobSkill[] {
  const asked = new Map(requirements.map((item) => [tagSlug(item.tag), item]))
  const skills = new Map<string, JobSkill>()
  for (const tag of tags) {
    const name = tag.trim().replace(/\s+/g, ' ')
    const slug = tagSlug(name)
    if (!name || skills.has(slug)) continue
    const requirement = asked.get(slug)
    skills.set(slug, {
      slug,
      name,
      required: requirement?.required ?? false,
      minYears: requirement?.minYears ?? null,
    })
  }
  return [...skills.values()].sort(
    (a, b) => Number(b.required) - Number(a.required) || a.name.localeCompare(b.name)
  )
}

/** What is wrong with the form beyond single fields, by field. */
export function projectProblems(
  data: Period & { tags: string[] },
  now: Date
): Record<string, string> {
  const problems: Record<string, string> = {}
  if (data.endsOn && data.endsOn < data.startsOn) {
    problems.endsOn = 'The end is before the start.'
  } else if (data.endsOn && isDayOver(data.endsOn, now)) {
    problems.endsOn = 'This day is over already.'
  }
  const wrong = data.tags.map((name) => skillProblem({ name })).find(Boolean)
  if (wrong) problems.tags = wrong.message
  return problems
}

/*
 * Places.
 */

export type PlaceCounts = {
  places: number
  placed: number
  /** Offers that wait for an answer. */
  offered: number
  waiting: number
}

/** Places nobody has. An offer does not hold one. */
export function openPlaces({ places, placed }: Pick<PlaceCounts, 'places' | 'placed'>) {
  return Math.max(0, places - placed)
}

/** Open places that nobody was offered yet. */
export function unofferedPlaces(counts: PlaceCounts) {
  return Math.max(0, openPlaces(counts) - counts.offered)
}

/**
 * Why this person cannot be offered a place now, or null. Each is a half
 * sentence that goes on after the name.
 */
export function offerProblem(person: {
  /** Where they are in this project; null when they never were. */
  place: { status: PlaceStatus; unanswered: number } | null
  /** Of the application the company knows them by, if there is one. */
  application: ApplicationStatus | null
  /** Known by a contact request, and the company still finds them in the pool. */
  inPool: boolean
}): string | null {
  const { place, application } = person
  switch (place?.status) {
    case 'offered':
      return 'has an offer already'
    case 'placed':
      return 'has a place already'
    case 'waiting':
      return 'is on the waiting list, and gets a place from there'
    case 'declined':
      return 'said no'
    case 'left':
      return 'left the project'
    case 'ended':
      if (place.unanswered >= PROJECT_LIMITS.unanswered) return 'has not answered twice'
  }
  if (application === 'withdrawn') return 'withdrew the application'
  if (application === 'rejected') return 'was rejected, and that has to be taken back first'
  // The same words for switched off and for hiding from this company.
  if (!application && !person.inPool) return 'cannot be found in the talent pool any more'
  return null
}

/**
 * The first day of somebody who joins now: with the project, or right after
 * the last day to answer when that has begun by then.
 */
export function defaultStart(project: Period, answerBy: string): string | null {
  if (project.startsOn > answerBy) return null
  const next = addDays(answerBy, 1)
  return project.endsOn && next > project.endsOn ? project.endsOn : next
}

/** What is wrong with the terms of an offer, by field, or null. */
export function offerTermsProblem(
  project: Period,
  terms: { answerBy: string; startsOn: string | null },
  now: Date
): { field: 'answerBy' | 'startsOn'; message: string } | null {
  const today = calendarDate(now)
  if (terms.answerBy < today) {
    return { field: 'answerBy', message: 'Choose a day that is not over.' }
  }
  if (terms.answerBy > addDays(today, PROJECT_LIMITS.answerDaysMax)) {
    return {
      field: 'answerBy',
      message: `Choose a day within the next ${PROJECT_LIMITS.answerDaysMax} days.`,
    }
  }
  if (project.endsOn && terms.answerBy > project.endsOn) {
    return { field: 'answerBy', message: 'The project ends before that day.' }
  }
  if (!terms.startsOn) return null
  if (terms.startsOn < project.startsOn) {
    return { field: 'startsOn', message: 'The project starts after that day.' }
  }
  if (project.endsOn && terms.startsOn > project.endsOn) {
    return { field: 'startsOn', message: 'The project ends before that day.' }
  }
  return null
}

/** The list with one of its ids at another position, counted from 1. */
export function moveTo<T>(list: T[], item: T, position: number): T[] {
  const others = list.filter((other) => other !== item)
  others.splice(Math.max(0, Math.min(others.length, position - 1)), 0, item)
  return others
}

/** "Ana Pop", "Ana Pop and Ben Yu", "Ana Pop, Ben Yu and 3 more". */
export function listNames(names: string[], most = 3) {
  const shown = names.slice(0, names.length > most ? most - 1 : most)
  const rest = names.length - shown.length
  const all = rest ? [...shown, `${rest} more`] : shown
  return all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`
}
