import { monthOf, monthRange, monthText } from '#domain/llm_usage'
import type { TopicGap } from '#domain/scorecard'

/**
 * The rules of the file for an auditor: which months can be chosen, and which
 * correction and which step belong to a suggestion. What goes into it is
 * listed in app/services/auditor/sources.ts.
 */

/** Enough for a year in one file. More is a second file. */
export const AUDITOR_MONTHS_MAX = 12
/** How far back the form goes. */
export const AUDITOR_MONTHS_BACK = 36

export const NOT_RECORDED = 'not recorded'

/** Whole calendar months in UTC, both included: "2026-10" to "2026-12". */
export type AuditorPeriod = { from: string; to: string }

/** The months somebody can choose, newest first: none from before the company was here. */
export function auditorMonths(now: Date, since: Date): string[] {
  const months: string[] = []
  const first = monthOf(since)
  for (let back = 0; back < AUDITOR_MONTHS_BACK; back++) {
    const month = monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back)))
    if (months.length > 0 && month < first) break
    months.push(month)
  }
  return months
}

const indexOf = (month: string) => {
  const [year, number] = month.split('-').map(Number)
  return year * 12 + number
}

/** Why there is no file for this period, or null. Nothing is guessed or cut short. */
export function auditorPeriodProblem({ from, to }: AuditorPeriod, now: Date): string | null {
  if (from > to) return 'The first month has to come before the last one.'
  if (to > monthOf(now)) return 'The last month is still to come.'
  if (indexOf(to) - indexOf(from) >= AUDITOR_MONTHS_MAX) {
    return `One file covers ${AUDITOR_MONTHS_MAX} months at most. Make a second one for the rest.`
  }
  return null
}

export function auditorRange({ from, to }: AuditorPeriod): { from: Date; to: Date } {
  return { from: monthRange(from).from, to: monthRange(to).to }
}

export function auditorPeriodText({ from, to }: AuditorPeriod) {
  return from === to ? monthText(from) : `${monthText(from)} to ${monthText(to)}`
}

/** Days and no times, like everywhere on the pages of a company. */
export function dayText(at: Date | null): string {
  return at ? at.toISOString().slice(0, 10) : ''
}

/** The first step after a suggestion, or null while there is none. The steps are in order. */
export function stepAfter<Step extends { at: Date }>(steps: Step[], suggestedAt: Date) {
  return steps.find((step) => step.at > suggestedAt) ?? null
}

/** What stands in the file where a model gave no score. */
export const GAP_WORDS: Partial<Record<TopicGap, { suggested: string; why: string }>> = {
  undecided: { suggested: 'not enough to say', why: 'the model found too little in the answers' },
  no_evidence: {
    suggested: 'not enough to say',
    why: 'nothing in the answers supported the score of the model, so the program dropped it',
  },
  failed: { suggested: 'nothing', why: 'the model gave no usable answer about this topic' },
}

/** No model is asked about a topic nobody reached or answered, so nothing was suggested. */
export function wasAsked({ score, gap }: { score: number | null; gap: TopicGap | null }) {
  return score !== null || (gap !== null && Object.hasOwn(GAP_WORDS, gap))
}

type Correction = { score: number | null; at: Date; byId: number | null }

/**
 * Which suggestion a person had in front of them. Scoring again keeps a
 * correction, so on the newest card it can be about an earlier suggestion; it
 * still counts there. A replaced suggestion has only what was corrected while
 * it stood.
 */
export function correctionOf(
  correction: Correction | undefined,
  suggestion: { from: Date; until: Date | null }
): (Correction & { about: 'this suggestion' | 'an earlier suggestion' }) | null {
  if (!correction) return null
  const { from, until } = suggestion
  if (until && correction.at >= until) return null
  if (correction.at >= from) return { ...correction, about: 'this suggestion' }
  return until ? null : { ...correction, about: 'an earlier suggestion' }
}

export function scoreWords(score: number | null) {
  return score === null ? 'not enough to say' : String(score)
}
