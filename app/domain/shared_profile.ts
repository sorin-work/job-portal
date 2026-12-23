import {
  calendarDate,
  describePreferences,
  isCalendarDate,
  type SharedPreferences,
} from './availability.js'
import { hasWebAddress, maskPersonal } from './mask.js'
import type { ProfileEducation, ProfileExperience, ProfileSkill } from './profile.js'

/**
 * A candidate's profile behind a link, for whoever has it. `sharedProfile` is
 * the only way out: the public page and the preview in the form both show what
 * it returns, and nothing else.
 */

export const SHARE_LIMITS = {
  /** Links that work at the same time. */
  live: 10,
  name: 60,
  line: 160,
  /** The longest a link can last, counted from the day it is saved. */
  maxDays: 180,
  usualDays: 30,
  /** How long an ended link stays on the list of its owner. */
  keepDays: 30,
} as const

export const SHARE_NAMES = {
  first: 'Only the first word of it',
  full: 'My whole name',
  none: 'No name',
} as const
export type ShareName = keyof typeof SHARE_NAMES

/** What can be on the page besides the name, in the order of the form. */
export const SHARE_PARTS = {
  headline: 'Headline',
  skills: 'Skills',
  experience: 'Experience',
  descriptions: 'What I did in each job',
  education: 'Education',
  availability: 'Availability',
  tests: 'Skill tests I passed',
  identity: 'That my identity was checked',
  links: 'GitHub account I confirmed',
} as const
export type SharePart = keyof typeof SHARE_PARTS

export type ShareChoice = { name: ShareName } & Record<SharePart, boolean>

const partKeys = Object.keys(SHARE_PARTS) as SharePart[]

/** Little on purpose. Everything else is a decision. */
export const USUAL_CHOICE: ShareChoice = {
  ...nothing(),
  name: 'first',
  headline: true,
  skills: true,
}

function nothing(): ShareChoice {
  return {
    name: 'none',
    ...(Object.fromEntries(partKeys.map((part) => [part, false])) as Record<SharePart, boolean>),
  }
}

/** A stored choice. What it does not say, such as a part added later, is off. */
export function readChoice(stored: unknown): ShareChoice {
  const choice = nothing()
  if (typeof stored !== 'object' || stored === null) return choice
  const given = stored as Record<string, unknown>
  if (typeof given.name === 'string' && Object.hasOwn(SHARE_NAMES, given.name)) {
    choice.name = given.name as ShareName
  }
  for (const part of partKeys) choice[part] = given[part] === true
  return choice
}

/** "First name, headline, skills", for the list of links. */
export function describeChoice(choice: ShareChoice) {
  const names = { full: 'Whole name', first: 'First name', none: 'No name' }
  const parts = partKeys
    .filter((part) => choice[part] && (part !== 'descriptions' || choice.experience))
    .map((part) => SHARE_PARTS[part])
  return [names[choice.name], ...parts].join(' · ')
}

/* --------------------------------------------------------- what goes out */

/**
 * All that a link can show, for the candidate's own form and for the function
 * below. An email address, a phone number, a minimum pay or anything about an
 * application has no place here, so no choice can let it out.
 */
export type ShareableFacts = {
  fullName: string
  headline: string | null
  skills: Array<Pick<ProfileSkill, 'name' | 'level' | 'years'>>
  experiences: Array<Omit<ProfileExperience, 'id' | 'source'>>
  educations: Array<Omit<ProfileEducation, 'id' | 'source'>>
  availability: Omit<SharedPreferences, 'minPay' | 'workPermits'> | null
  /** Passed, valid and shown to companies; the name of the test, not of the skill. */
  tests: Array<{ name: string; month: string }>
  /** The month, while a check stands that confirmed the name on the profile. */
  identity: string | null
  /** Accounts the candidate signed in to, never other links. */
  links: Array<{ url: string; confirmed: string }>
}

export type SharedProfile = {
  name: string | null
  headline: string | null
  /** The candidate's own line for whoever has the link. */
  line: string | null
  skills: ShareableFacts['skills']
  experiences: ShareableFacts['experiences']
  educations: ShareableFacts['educations']
  availability: Array<{ label: string; value: string }>
  /** What this site has checked, apart from what people say about themselves. */
  checked: {
    tests: ShareableFacts['tests']
    identity: { month: string; nameShown: boolean } | null
    links: ShareableFacts['links']
  }
  /** The last day of the link, "2027-01-31". */
  endsOn: string
}

/**
 * What a stranger sees. A part that is off looks exactly like one there is
 * nothing to say about, so the page never tells what somebody holds back.
 */
export function sharedProfile(input: {
  facts: ShareableFacts
  choice: ShareChoice
  line: string | null
  endsOn: string
  today?: string
}): SharedProfile {
  const { facts, choice } = input
  // Whoever leaves the name out does not want it in the middle of a text.
  const text = (value: string) =>
    choice.name === 'full' ? value : maskPersonal(value, { fullName: facts.fullName, phone: null })
  const maybe = (value: string | null) => (value === null ? null : text(value))

  return {
    name: { full: facts.fullName, first: firstWord(facts.fullName), none: null }[choice.name],
    headline: choice.headline ? maybe(facts.headline) : null,
    line: input.line || null,
    skills: choice.skills
      ? facts.skills.map(({ name, level, years }) => ({ name: text(name), level, years }))
      : [],
    experiences: choice.experience
      ? facts.experiences.map((job) => ({
          title: text(job.title),
          company: text(job.company),
          location: maybe(job.location),
          startMonth: job.startMonth,
          endMonth: job.endMonth,
          description: choice.descriptions ? maybe(job.description) : null,
        }))
      : [],
    educations: choice.education
      ? facts.educations.map((study) => ({
          school: text(study.school),
          degree: maybe(study.degree),
          field: maybe(study.field),
          startYear: study.startYear,
          endYear: study.endYear,
        }))
      : [],
    availability:
      choice.availability && facts.availability
        ? describePreferences({ ...facts.availability, minPay: null, workPermits: [] }, input.today)
        : [],
    checked: {
      tests: choice.tests ? facts.tests.map(({ name, month }) => ({ name, month })) : [],
      identity:
        choice.identity && facts.identity
          ? { month: facts.identity, nameShown: choice.name === 'full' }
          : null,
      links: choice.links ? facts.links.map(({ url, confirmed }) => ({ url, confirmed })) : [],
    },
    endsOn: input.endsOn,
  }
}

export function firstWord(name: string) {
  return name.trim().split(/\s+/)[0]
}

/**
 * Text of the profile without email addresses, phone numbers and web
 * addresses, and without characters that turn the direction of what follows.
 * The page stands on this site, so it must not be a place to put links.
 */
export function withoutContacts(text: string, phone: string | null) {
  return maskPersonal(withoutTricks(text), { fullName: '', phone })
}

/** The same for a company or a school, which can be called Booking.com. */
export function nameWithoutContacts(name: string, phone: string | null) {
  return /^[\w-]+(?:\.[\w-]+)+$/.test(name) ? name : withoutContacts(name, phone)
}

const withoutTricks = (text: string) =>
  // Control characters other than tab and new line, and marks for the direction
  // of writing.
  text.replace(/(?![\t\n])\p{Cc}|[\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, '')

/* -------------------------------------------------------------- the form */

/** The line as it is stored: one line of plain text. */
export function tidyLine(text: string) {
  return withoutTricks(text.replace(/\s+/g, ' ')).trim()
}

/**
 * Anybody can make an account, and the page has the name of this site on it.
 * An address to answer to is what the line is for; a website is what somebody
 * would want who sends people on to a trap.
 */
export function lineProblem(line: string): string | null {
  return hasWebAddress(line)
    ? 'Leave out web addresses. An email address or a phone number is fine.'
    : null
}

export function dayAfter(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return calendarDate(date)
}

export function lastDay(today = calendarDate()) {
  return dayAfter(today, SHARE_LIMITS.maxDays)
}

export function endProblem(endsOn: string, today = calendarDate()): string | null {
  if (!isCalendarDate(endsOn)) return 'Give the last day of the link.'
  if (endsOn < today) return 'This day is over. Choose today or a later one.'
  if (endsOn > lastDay(today)) {
    return `A link lasts ${SHARE_LIMITS.maxDays} days at most. You can move the end later on.`
  }
  return null
}

/* -------------------------------------------------------------- visits */

/**
 * Programs that fetch a page because somebody pasted its address into a chat,
 * and others that say they are one. They name themselves; those that do not are
 * counted like a person, and the form says so.
 */
const ROBOT =
  // Cubot makes phones. The app of Telegram names itself in its browser, too.
  /(?<!cu)bot\b|crawl|spider|preview|facebookexternalhit|whatsapp\/|embedly|iframely|curl\/|wget\/|python-|headlesschrome/i

/** The browser's name is looked at here and not kept. */
export function countsAsVisit(request: {
  method: string
  userAgent: string | undefined
  /** `Sec-Purpose` or `Purpose`: a page that is fetched in case it is wanted. */
  purpose: string | undefined
}) {
  if (request.method !== 'GET') return false
  if (/prefetch|prerender/i.test(request.purpose ?? '')) return false
  return Boolean(request.userAgent) && !ROBOT.test(request.userAgent!)
}
