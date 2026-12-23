import { calendarDate, formatCalendarDate, isCalendarDate } from './availability.js'
import { SALARY_PERIODS, type SalaryPeriod } from './job_options.js'
import type { ApplicationStatus } from '#models/application'

/**
 * Offers on an application: the terms, the text around them, and what may
 * happen to an offer when. Shared by the server and the pages.
 */

export const OFFER_KINDS = {
  employee: 'Employee',
  contractor: 'Contractor',
} as const
export type OfferKind = keyof typeof OFFER_KINDS

/**
 * `called_off` is an accepted offer that the company says no longer holds.
 * `sent` can have run out already: the scheduler writes "expired" a little
 * later, and until then offerState goes by the clock.
 */
export type OfferStatus =
  'draft' | 'sent' | 'accepted' | 'declined' | 'withdrawn' | 'expired' | 'called_off'

/**
 * `company`: a click. `replaced`: a new version was sent. `rejected`: the
 * applicant was. `application`: the candidate withdrew the application.
 */
export type WithdrawnBecause = 'company' | 'replaced' | 'rejected' | 'application'

/** Hundredths of the currency, so that adding up never rounds. */
export type OfferPay = { cents: number; currency: string; period: SalaryPeriod }

export type OfferTerms = {
  role: string
  kind: OfferKind
  pay: OfferPay
  hoursPerWeek: number
  /** Plain calendar dates, "2027-03-01". */
  startDate: string
  endDate: string | null
  /** The last day on which it can be accepted. */
  validUntil: string
}

/**
 * Everything the candidate was shown, in the form it is kept and hashed in.
 * It is written once, when the offer is sent, and never worked out again.
 */
export type OfferRecord = {
  format: 1
  offer: number
  version: number
  company: string
  /** For whom the company looks, on adverts of the board's own company. */
  client: string | null
  candidate: string
  sentBy: string
  terms: OfferTerms
  /** The text with the placeholders filled in, sanitised. */
  html: string
  signing: string
  /** What stands next to the tick. */
  statement: string
}

export const OFFER_LIMITS = {
  text: 20_000,
  templates: 10,
  /** Days an offer can be open at most. */
  validDays: 90,
  /** Days until the first day of work at most. */
  startDays: 730,
  payCents: 1_000_000_000,
  hours: { min: 0.5, max: 80 },
  reason: 1000,
} as const

/** What a new offer suggests. */
export const OFFER_VALID_DAYS = 7
/** How long an accepted offer is kept for the company after the candidate's account is gone. */
export const OFFER_KEEP_YEARS = 10

export const SIGNING_TYPED = 'typed'
export const OFFER_STATEMENT = 'I have read this offer and I accept it as it is shown here.'

/* ------------------------------------------------------------------ terms */

/** "€42.50 per hour", "€60,000 per year". */
export function formatOfferPay(pay: OfferPay) {
  const amount = new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: pay.currency,
    minimumFractionDigits: pay.cents % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(pay.cents / 100)
  return `${amount} ${SALARY_PERIODS[pay.period]}`
}

export function formatHours(kind: OfferKind, hours: number) {
  return kind === 'contractor' ? `Up to ${hours}` : String(hours)
}

export function describeTerms(terms: OfferTerms): Array<{ label: string; value: string }> {
  return [
    { label: 'Role', value: terms.role },
    { label: 'Works as', value: OFFER_KINDS[terms.kind] },
    { label: 'Pay', value: formatOfferPay(terms.pay) },
    { label: 'Hours per week', value: formatHours(terms.kind, terms.hoursPerWeek) },
    { label: 'First day', value: formatCalendarDate(terms.startDate) },
    { label: 'Last day', value: terms.endDate ? formatCalendarDate(terms.endDate) : 'No end date' },
  ]
}

/** What somebody typed as an amount, "42.50", in hundredths. Null for anything else. */
export function parseAmount(typed: string): number | null {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(typed.trim())
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

export function formatAmount(cents: number) {
  return cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100)
}

export function addDays(date: string, days: number) {
  return calendarDate(new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY))
}

const DAY = 86_400_000

/**
 * What keeps these terms from being offered today, by field. Asked when a
 * draft is saved and again when it is sent, because days go by in between.
 */
export function termsProblems(
  terms: Pick<OfferTerms, 'startDate' | 'endDate' | 'validUntil'>,
  today = calendarDate()
): Partial<Record<'startDate' | 'endDate' | 'validUntil', string>> {
  const problems: ReturnType<typeof termsProblems> = {}
  const { startDate, endDate, validUntil } = terms
  if (startDate < today) problems.startDate = 'The first day is in the past.'
  else if (startDate > addDays(today, OFFER_LIMITS.startDays)) {
    problems.startDate = 'The first day is more than two years away.'
  }
  if (endDate && endDate < startDate) problems.endDate = 'The last day is before the first.'
  if (validUntil < today) problems.validUntil = 'This day is in the past.'
  else if (validUntil > startDate) {
    problems.validUntil = 'It has to be answered by the first day of work.'
  } else if (validUntil > addDays(today, OFFER_LIMITS.validDays)) {
    problems.validUntil = `An offer can be open for ${OFFER_LIMITS.validDays} days at most.`
  }
  return problems
}

/**
 * The moment an offer runs out. "Until 5 January" holds until that day is
 * over everywhere on earth, so nobody loses the evening to a time zone.
 */
export function expiryOf(validUntil: string): Date {
  if (!isCalendarDate(validUntil)) throw new Error('not a calendar date')
  return new Date(Date.parse(`${validUntil}T00:00:00Z`) + DAY + DAY / 2)
}

/* ------------------------------------------------------------- the text */

/** The only things a text can ask for, with what the form says about them. */
export const OFFER_PLACEHOLDERS = {
  candidate: 'Name of the candidate',
  company: 'Name of your company',
  sender: 'Name of whoever sends the offer',
  role: 'Role',
  kind: 'Employee or contractor',
  pay: 'Pay, for example "€60,000 per year"',
  hours: 'Hours per week',
  start_date: 'First day',
  end_date: 'Last day, or "no end date"',
  valid_until: 'Last day to accept',
  today: 'Day of sending',
} as const
export type OfferPlaceholder = keyof typeof OFFER_PLACEHOLDERS

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g
const TAG_OR_PLACEHOLDER = /<[^>]*>|\{\{\s*([^{}]*?)\s*\}\}/g

const isPlaceholder = (name: string): name is OfferPlaceholder =>
  Object.hasOwn(OFFER_PLACEHOLDERS, name)

/** Why a text cannot be used, or null. */
export function placeholderProblem(text: string): string | null {
  const unknown = [...text.matchAll(PLACEHOLDER)]
    .filter(([, name]) => !isPlaceholder(name))
    .map(([whole]) => whole)
  if (unknown.length) {
    return `Not a placeholder: ${[...new Set(unknown)].slice(0, 5).join(', ')}. Use those from the list.`
  }
  return /\{\{|\}\}/.test(text.replace(PLACEHOLDER, ''))
    ? 'A placeholder is not closed. It looks like {{role}}.'
    : null
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!
  )

/**
 * Puts the values into HTML that is rendered and sanitised already. They go
 * in as text: a candidate whose name is Markdown, HTML or another
 * placeholder is shown by exactly that name. Tags are passed over, so that
 * no value becomes the address of a link.
 */
export function fillPlaceholders(html: string, values: Record<OfferPlaceholder, string>): string {
  return html.replace(TAG_OR_PLACEHOLDER, (whole, name: string | undefined) =>
    name !== undefined && isPlaceholder(name) ? escapeHtml(values[name]) : whole
  )
}

export function placeholderValues(
  terms: OfferTerms,
  people: { candidate: string; company: string; sender: string },
  today = calendarDate()
): Record<OfferPlaceholder, string> {
  return {
    ...people,
    role: terms.role,
    kind: OFFER_KINDS[terms.kind].toLowerCase(),
    pay: formatOfferPay(terms.pay),
    hours: String(terms.hoursPerWeek),
    start_date: formatCalendarDate(terms.startDate),
    end_date: terms.endDate ? formatCalendarDate(terms.endDate) : 'no end date',
    valid_until: formatCalendarDate(terms.validUntil),
    today: formatCalendarDate(today),
  }
}

/** To start from when a company has no template yet. The gaps have to be filled in. */
export const OFFER_EXAMPLES: Record<OfferKind, string> = {
  employee: `Dear {{candidate}},

we are glad to offer you the position of **{{role}}** at {{company}}.

You start on {{start_date}} and work {{hours}} hours per week for {{pay}}, before tax.

## What we agree on

- Place of work: [fill in: place of work]
- Paid holiday: [fill in: days per year]
- Trial period and notice: [fill in: trial period and notice]

You can accept this offer until {{valid_until}}.

{{sender}}, {{company}}`,
  contractor: `Dear {{candidate}},

{{company}} would like to work with you as an independent contractor in the role of **{{role}}**.

You start on {{start_date}}, for up to {{hours}} hours per week at {{pay}}, plus VAT where it applies.

## What we agree on

- Work to be done: [fill in: description of the work]
- Invoices and payment: [fill in: how and when]
- Ending the contract early: [fill in: notice]

You can accept this offer until {{valid_until}}.

{{sender}}, {{company}}`,
}

/* ----------------------------------------------------------- the lifecycle */

/** What an offer is for whoever looks at it now. `open` is the only one that can be accepted. */
export type OfferState =
  'draft' | 'open' | 'hold' | 'accepted' | 'declined' | 'withdrawn' | 'expired' | 'called_off'

export function offerState(
  offer: { status: OfferStatus; expiresAt: Date | null; onHold: boolean },
  now: Date
): OfferState {
  if (offer.status !== 'sent') return offer.status
  if (offer.expiresAt! <= now) return 'expired'
  return offer.onHold ? 'hold' : 'open'
}

export const OFFER_STATE_LABELS: Record<OfferState, string> = {
  draft: 'Draft',
  open: 'Waiting for an answer',
  hold: 'On hold',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  expired: 'Ran out',
  called_off: 'Called off',
}

/** Why an offer cannot be answered, for the candidate. */
export const ANSWER_REFUSALS: Record<Exclude<OfferState, 'open'>, string> = {
  draft: 'This offer was not sent yet.',
  hold: 'This offer is on hold, because the advert or the company is being checked by the people who run this site.',
  accepted: 'You have accepted this offer already.',
  declined: 'You have declined this offer.',
  withdrawn: 'The company has withdrawn this offer, so it cannot be answered any more.',
  expired: 'The time to answer this offer is over.',
  called_off: 'This offer does not hold any more.',
}

/**
 * What a move of the application means for the offer that is out. While one
 * is, the application stays at "offer": hired needs the yes, and going back
 * needs the offer to be withdrawn first. A rejection takes an open offer
 * along. Without a live offer every move is as free as it always was.
 */
export function moveWithOffer(
  offer: 'open' | 'accepted' | null,
  to: ApplicationStatus
): { refused: string } | { withdraw: boolean } {
  if (offer === null) return { withdraw: false }
  if (offer === 'accepted') {
    if (to === 'hired') return { withdraw: false }
    return {
      refused:
        'The candidate has accepted your offer. If that no longer holds, call the offer off first.',
    }
  }
  if (to === 'rejected') return { withdraw: true }
  return {
    refused:
      to === 'hired'
        ? 'Your offer is not answered yet. Wait for the answer, or withdraw the offer if you agreed in another way.'
        : 'An offer is waiting for an answer. Withdraw it first.',
  }
}

const REMIND_BEFORE = 2 * DAY

/**
 * One reminder, two days before the end. Not for an offer that was open for
 * three days or less to begin with: the first email is still fresh.
 */
export function reminderDue(
  offer: { sentAt: Date; expiresAt: Date; remindedAt: Date | null },
  now: Date
) {
  const left = offer.expiresAt.getTime() - now.getTime()
  const whole = offer.expiresAt.getTime() - offer.sentAt.getTime()
  return offer.remindedAt === null && left > 0 && left <= REMIND_BEFORE && whole > 3 * DAY
}
