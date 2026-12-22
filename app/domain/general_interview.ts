import type { ApplicationStatus } from '#models/application'
import type { InterviewEnd, InterviewStatus } from './interview.js'
import { isActive } from './pipeline.js'

/**
 * A general interview: one per field, taken from the profile and shown to
 * the companies the candidate picks. The rules here say what counts, until
 * when, and who gets to see it. Everything about the turns, the clock and the
 * scores is the same as for the interview of an advert.
 */

export const GENERAL_FIELDS = ['backend', 'data', 'design', 'support'] as const
export type GeneralField = (typeof GENERAL_FIELDS)[number]

export const GENERAL_FIELD_LABELS: Record<GeneralField, string> = {
  backend: 'Backend development',
  data: 'Data and analytics',
  design: 'Product design',
  support: 'Customer support',
}

/** A new one can be attached for this long after its end. */
export const GENERAL_VALID_MONTHS = 6
/** From one start to the next. */
export const GENERAL_RETAKE_MONTHS = 1

export function isGeneralField(value: unknown): value is GeneralField {
  return (GENERAL_FIELDS as readonly unknown[]).includes(value)
}

/** Calendar months; the 31st becomes the last day of a shorter month. */
function addMonths(date: Date, months: number): Date {
  const out = new Date(date)
  out.setUTCDate(1)
  out.setUTCMonth(out.getUTCMonth() + months)
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate()
  out.setUTCDate(Math.min(date.getUTCDate(), last))
  return out
}

export const validUntil = (finishedAt: Date) => addMonths(finishedAt, GENERAL_VALID_MONTHS)
export const isValid = (finishedAt: Date, now: Date) => now < validUntil(finishedAt)

/** When the next attempt can start, or null when it can right away. */
export function retakeFrom(lastStartedAt: Date | null, now: Date): Date | null {
  if (!lastStartedAt) return null
  const from = addMonths(lastStartedAt, GENERAL_RETAKE_MONTHS)
  return from > now ? from : null
}

type Attempt = {
  status: InterviewStatus
  endReason: InterviewEnd | null
  answers: number
}

/**
 * Whether an attempt is the candidate's interview from now on, in place of an
 * earlier one. One that broke off, for whatever reason, or that has not a
 * single answer in it, replaces nothing and is shown to nobody.
 */
export function counts({ status, endReason, answers }: Attempt) {
  return status === 'finished' && (endReason === 'complete' || endReason === 'time') && answers > 0
}

/**
 * An attempt that does not use up the month: the app failed, or never got as
 * far as a question.
 */
export function isFree(attempt: { endReason: InterviewEnd | null; questions: number }) {
  return attempt.endReason === 'technical' || attempt.questions === 0
}

/**
 * Whether the team of an application it is attached to can read it. Attaching
 * is a permission to read the latest one, so a retake shows up by itself. But
 * not after the application is over: then the company has no use for
 * something new about the candidate.
 *
 * It says yes or no and never why. An interview that is gone looks the same
 * as one that was never attached, so nobody learns about other attempts.
 */
export function shownToTeam(facts: {
  finishedAt: Date
  status: ApplicationStatus
  /** When the application was hired, rejected or withdrawn. */
  closedAt: Date | null
  onHold: boolean
}): boolean {
  if (facts.onHold) return false
  if (isActive(facts.status)) return true
  return facts.closedAt !== null && facts.finishedAt <= facts.closedAt
}

/** What stands in for the advert in what the interviewing model gets. */
export function generalBrief(field: GeneralField) {
  const label = GENERAL_FIELD_LABELS[field]
  return {
    title: label,
    description: `This is a general interview about ${label.toLowerCase()}. It is not for one job: the candidate may show it to several employers. Ask about their work in this field, and nothing about a certain company, advert or application.`,
  }
}
