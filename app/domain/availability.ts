import {
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  type EmploymentType,
  type RemotePolicy,
  type SalaryPeriod,
} from './job_options.js'
import { formatSalary } from './salary.js'

/**
 * When, how much and from where a candidate can work, and for what pay.
 * Shared by the profile, the apply form and the employer's pages.
 */

export type Pay = { amount: number; currency: string; period: SalaryPeriod }

/** Permission to work in a country. Never nationality or citizenship. */
export type WorkPermit = { country: string; needed: boolean }

/** What may leave the candidate's own pages. `minPay` is here only if shared. */
export type SharedPreferences = {
  /** A plain calendar date, "2027-03-01". In the past it means right away. */
  availableFrom: string | null
  hoursPerWeek: number | null
  minPay: Pay | null
  employmentTypes: EmploymentType[]
  remotePolicies: RemotePolicy[]
  timeZone: string | null
  workPermits: WorkPermit[]
}

/** The candidate's own answers, with the switch that decides about the pay. */
export type PreferenceAnswers = SharedPreferences & { shareMinPay: boolean }

export const HOURS_PER_WEEK = { min: 1, max: 80 } as const
export const MAX_WORK_PERMITS = 15

/**
 * The answers as they go to an employer. A private minimum pay is dropped
 * here, before anything is stored where the employer could load it, and a
 * dropped one looks the same as one that was never given. Null when nothing
 * is left to say.
 */
export function sharedPreferences(answers: PreferenceAnswers): SharedPreferences | null {
  const shared: SharedPreferences = {
    availableFrom: answers.availableFrom,
    hoursPerWeek: answers.hoursPerWeek,
    minPay: answers.shareMinPay ? answers.minPay : null,
    employmentTypes: answers.employmentTypes,
    remotePolicies: answers.remotePolicies,
    timeZone: answers.timeZone,
    workPermits: answers.workPermits,
  }
  const empty = Object.values(shared).every((value) =>
    Array.isArray(value) ? value.length === 0 : value === null
  )
  return empty ? null : shared
}

/*
 * Dates. They are calendar days without a time, so they are compared and
 * formatted as such and never shift with the reader's time zone.
 */

/** A real date from this century, so Postgres takes it too. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function calendarDate(at: Date = new Date()) {
  return at.toISOString().slice(0, 10)
}

export function formatCalendarDate(value: string) {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${value}T00:00:00Z`)
  )
}

/** Null when the candidate has not said. */
export function canStartBy(availableFrom: string | null, by: string): boolean | null {
  return availableFrom === null ? null : availableFrom <= by
}

export function describeStart(availableFrom: string, today = calendarDate()) {
  return canStartBy(availableFrom, today) ? 'Right away' : formatCalendarDate(availableFrom)
}

/*
 * Pay across periods.
 */

/**
 * What a year and a month of full-time work are taken to be. An hourly rate
 * is compared as if it were paid for all of it: no unpaid holidays, and not
 * the hours the candidate asks for, because the question is which rate is
 * higher and not who ends the year with more.
 */
export const PAY_ASSUMPTIONS = { hoursPerWeek: 40, weeksPerYear: 52, monthsPerYear: 12 } as const

const UNITS_PER_YEAR: Record<SalaryPeriod, number> = {
  year: 1,
  month: PAY_ASSUMPTIONS.monthsPerYear,
  hour: PAY_ASSUMPTIONS.hoursPerWeek * PAY_ASSUMPTIONS.weeksPerYear,
}

/** The same pay per another period, not rounded. */
export function convertPay(pay: Pay, period: SalaryPeriod): Pay {
  const amount = (pay.amount * UNITS_PER_YEAR[pay.period]) / UNITS_PER_YEAR[period]
  return { amount, currency: pay.currency, period }
}

/**
 * Below zero when a is less than b, zero when equal, above when more. Null
 * for two currencies: there are no exchange rates here.
 */
export function comparePay(a: Pay, b: Pay): number | null {
  if (a.currency !== b.currency) return null
  return Math.sign(convertPay(a, 'year').amount - convertPay(b, 'year').amount)
}

export function formatPay(pay: Pay) {
  return formatSalary({
    min: pay.amount,
    max: pay.amount,
    currency: pay.currency,
    period: pay.period,
  })!
}

/*
 * Time zones.
 */

/** An IANA name such as "Europe/Lisbon". Bare offsets ("+02:00") are not. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64) return false
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(value)) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** Every zone the runtime knows; UTC is missing from its own list. */
export function timeZones(): string[] {
  return [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])]
}

export function formatTimeZone(zone: string) {
  return zone.replace(/_/g, ' ')
}

/** How far the zone's clocks are ahead of UTC at that moment, in ms. */
export function offsetAt(instant: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant)
  const get = (type: string) => Number(parts.find((part) => part.type === type)!.value)
  const wall = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second')
  )
  return wall - instant
}

/**
 * The moment the clocks in a zone show an hour of a day. The offset is read
 * twice, because the first guess can fall on the other side of a change to
 * or from summer time.
 */
function instantOf(day: number, hour: number, zone: string) {
  const wall = day + hour * HOUR
  const guess = wall - offsetAt(wall, zone)
  return wall - offsetAt(guess, zone)
}

const HOUR = 3_600_000
export const WORKING_DAY = { from: 9, to: 17 } as const

/**
 * Hours two people work at the same time when both keep the same hours on
 * their own clock. It is asked for a date because the answer changes with
 * summer time, which starts on different days in different countries (and
 * never in many). The date is the first zone's day; in the second zone part
 * of it can be the day before or after, so those count too. Weekends are not
 * looked at.
 */
export function overlapHours(
  zoneA: string,
  zoneB: string,
  date: string,
  hours: { from: number; to: number } = WORKING_DAY
): number {
  const day = Date.parse(`${date}T00:00:00Z`)
  const from = instantOf(day, hours.from, zoneA)
  const to = instantOf(day, hours.to, zoneA)
  let shared = 0
  for (const shift of [-24, 0, 24]) {
    const otherFrom = instantOf(day + shift * HOUR, hours.from, zoneB)
    const otherTo = instantOf(day + shift * HOUR, hours.to, zoneB)
    shared += Math.max(0, Math.min(to, otherTo) - Math.max(from, otherFrom))
  }
  return shared / HOUR
}

/*
 * Countries for the work permit answers: ISO 3166 codes, and EU for the
 * right to work anywhere in it. Names come from the runtime.
 */
export const PERMIT_COUNTRIES = (
  'EU AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS ' +
  'BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG ' +
  'EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT ' +
  'HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS ' +
  'LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG ' +
  'NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD ' +
  'SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ')

const names = new Intl.DisplayNames('en', { type: 'region' })

export function countryName(code: string) {
  return names.of(code) ?? code
}

/*
 * Words for the pages.
 */

/**
 * The answers as label and value, in a fixed order and without the ones that
 * were not given. A minimum pay that is absent is not mentioned.
 */
export function describePreferences(
  prefs: SharedPreferences,
  today = calendarDate()
): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = []
  const add = (label: string, value: string | null) => {
    if (value) rows.push({ label, value })
  }
  const countries = (needed: boolean) =>
    prefs.workPermits
      .filter((permit) => permit.needed === needed)
      .map((permit) => countryName(permit.country))
      .join(', ')

  add('Can start', prefs.availableFrom ? describeStart(prefs.availableFrom, today) : null)
  add('Hours per week', prefs.hoursPerWeek ? String(prefs.hoursPerWeek) : null)
  add('Minimum pay', prefs.minPay ? formatPay(prefs.minPay) : null)
  add('Employment', prefs.employmentTypes.map((type) => EMPLOYMENT_TYPES[type]).join(', '))
  add('Place of work', prefs.remotePolicies.map((policy) => REMOTE_POLICIES[policy]).join(', '))
  add('Time zone', prefs.timeZone ? formatTimeZone(prefs.timeZone) : null)
  add('Can work without a permit in', countries(false))
  add('Would need a work permit for', countries(true))
  return rows
}

/*
 * The employer's filters.
 */

export type AvailabilityFilter = { startBy: string | null; minHours: number | null }

/**
 * Reads the filters from a query string; what is malformed is dropped. There
 * is deliberately none for pay: an employer who could filter by it would
 * find a private minimum in a few tries.
 */
export function parseAvailabilityFilter(raw: Record<string, unknown>): AvailabilityFilter {
  const hours = typeof raw.min_hours === 'string' ? Number(raw.min_hours) : Number.NaN
  return {
    startBy: isCalendarDate(raw.start_by) ? raw.start_by : null,
    minHours:
      Number.isInteger(hours) && hours >= HOURS_PER_WEEK.min && hours <= HOURS_PER_WEEK.max
        ? hours
        : null,
  }
}

export function hasAvailabilityFilter(filter: AvailabilityFilter) {
  return filter.startBy !== null || filter.minHours !== null
}

/** The filters back as query string values. */
export function availabilityParams(filter: AvailabilityFilter) {
  return { start_by: filter.startBy, min_hours: filter.minHours }
}

/** Which of the questions asked by the filter this applicant left open. */
export function unanswered(
  answers: Pick<SharedPreferences, 'availableFrom' | 'hoursPerWeek'>,
  filter: AvailabilityFilter
): string[] {
  const open: string[] = []
  if (filter.startBy !== null && answers.availableFrom === null) open.push('start date')
  if (filter.minHours !== null && answers.hoursPerWeek === null) open.push('hours')
  return open
}
