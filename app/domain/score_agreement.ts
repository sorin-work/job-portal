import type { TopicGap } from '#domain/scorecard'

/**
 * How often the team kept what a model suggested, per topic and model. It is
 * counted over all companies for the people who run the site, so a topic
 * shows up only when enough interviews of enough companies stand behind it:
 * the title of a topic is written by a company and can give it away.
 */

/** A model looked at these. The others are gaps without an opinion in them. */
export const GAPS_WITH_OPINION: TopicGap[] = ['undecided', 'no_evidence']

/** One suggestion of a model, and what a person made of it. */
export type Suggestion = {
  model: string
  title: string
  companyId: number
  interviewId: number
  /** Null is "not enough to say", here and in the correction. */
  suggested: number | null
  /** Null when nobody touched it, which does not mean that somebody agreed. */
  correction: { score: number | null } | null
}

export const MIN_COMPANIES = 3
export const MIN_INTERVIEWS = 10
/** Fewer corrections than this are one person's opinion on one day. */
export const MIN_CORRECTIONS = 5

export type AgreementRow = {
  /** Null for all the topics that are too rare to be named. */
  title: string | null
  suggestions: number
  /** Null: some, but fewer than MIN_CORRECTIONS. */
  corrected: number | null
  /** Suggestions that nobody changed. An upper limit for the agreement. */
  keptShare: number | null
  /** What the corrections did; null when they are too few. */
  changes: {
    higher: number
    lower: number
    /** Confirmed: a person entered the same score. */
    same: number
    scoreAdded: number
    scoreRemoved: number
    /** Points between correction and suggestion where both are scores; null when too few are. */
    average: number | null
  } | null
}

export type ModelAgreement = {
  model: string
  rows: AgreementRow[]
  /** There are more topics, too few to say anything about. */
  leftOut: boolean
}

const keyOf = (title: string) => title.trim().replace(/\s+/g, ' ').toLowerCase()

const enough = (list: Suggestion[]) =>
  new Set(list.map((item) => item.companyId)).size >= MIN_COMPANIES &&
  new Set(list.map((item) => item.interviewId)).size >= MIN_INTERVIEWS

function groupBy(list: Suggestion[], key: (item: Suggestion) => string) {
  const groups = new Map<string, Suggestion[]>()
  for (const item of list) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}

export function agreement(suggestions: Suggestion[]): ModelAgreement[] {
  return [...groupBy(suggestions, (item) => item.model)]
    .map(([model, ofModel]) => {
      const named: AgreementRow[] = []
      const rare: Suggestion[] = []
      for (const group of groupBy(ofModel, (item) => keyOf(item.title)).values()) {
        if (enough(group)) named.push(rowOf(group[0].title.trim(), group))
        else rare.push(...group)
      }
      named.sort((a, b) => b.suggestions - a.suggestions || a.title!.localeCompare(b.title!))
      const others = enough(rare)
      return {
        model,
        rows: others ? [...named, rowOf(null, rare)] : named,
        leftOut: rare.length > 0 && !others,
      }
    })
    .filter(({ rows }) => rows.length > 0)
    .sort((a, b) => a.model.localeCompare(b.model))
}

function rowOf(title: string | null, list: Suggestion[]): AgreementRow {
  const corrected = list.filter((item) => item.correction !== null)
  const few = corrected.length > 0 && corrected.length < MIN_CORRECTIONS
  const changed = corrected.filter((item) => item.correction!.score !== item.suggested)
  return {
    title,
    suggestions: list.length,
    corrected: few ? null : corrected.length,
    keptShare: few ? null : (list.length - changed.length) / list.length,
    changes: corrected.length >= MIN_CORRECTIONS ? changesOf(corrected) : null,
  }
}

function changesOf(corrected: Suggestion[]): NonNullable<AgreementRow['changes']> {
  const pairs = corrected.map(({ suggested, correction }) => [suggested, correction!.score])
  const steps = pairs.flatMap(([from, to]) => (from !== null && to !== null ? [to - from] : []))
  return {
    higher: steps.filter((step) => step > 0).length,
    lower: steps.filter((step) => step < 0).length,
    same: pairs.filter(([from, to]) => from === to).length,
    scoreAdded: pairs.filter(([from, to]) => from === null && to !== null).length,
    scoreRemoved: pairs.filter(([from, to]) => from !== null && to === null).length,
    average:
      steps.length >= MIN_CORRECTIONS
        ? steps.reduce((sum, step) => sum + step, 0) / steps.length
        : null,
  }
}
