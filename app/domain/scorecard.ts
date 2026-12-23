import { findQuote } from '#domain/quotes'
import type { Redacted } from '#domain/redaction'
import { TERMS_WITH_SCORING, type InterviewStatus, type InterviewTopic } from '#domain/interview'
import type { Exchange } from '#domain/interview_prompt'

/**
 * What a model may suggest about an interview. It fills in a score, a reason
 * and quotes per topic; whether that counts is decided here. There is no
 * score for the whole interview, on purpose: one number would be used to rank
 * people, and it would hide what it is made of.
 */

export const SCORES = [1, 2, 3, 4, 5] as const
export type Score = (typeof SCORES)[number]

/** For the model and for the team, so that both mean the same by a 3. */
export const SCORE_MEANINGS: Record<Score, string> = {
  1: 'the answers show that this is missing',
  2: 'a little of it, or only in general words',
  3: 'some of it, with gaps',
  4: 'most of it, with a concrete example',
  5: 'all of it, concrete and thought through',
}

/** Why a topic has no score. None of these says anything about the candidate. */
export type TopicGap = 'not_reached' | 'no_answer' | 'undecided' | 'no_evidence' | 'failed'

export const TOPIC_GAPS: Record<TopicGap, string> = {
  not_reached: 'The interview ended before this topic.',
  no_answer: 'The candidate did not write anything about it.',
  undecided: 'The AI model found too little in the answers.',
  no_evidence:
    'The AI model suggested a score, but quoted nothing from the answers that supports it. So the score is left out.',
  failed: 'The AI model gave nothing usable about this topic.',
}

export type TopicScore = {
  title: string
  /** Null is "not enough to say", and `gap` says why. */
  score: Score | null
  gap: TopicGap | null
  reason: string | null
  /** The candidate's own words, copied from the answers and not from the model. */
  quotes: string[]
}

/**
 * Scores that a later scoring replaced: what was suggested by which model, and
 * no reason and no quote, because those are about the candidate and nobody
 * reads them any more.
 */
export type EarlierScores = {
  scoredAt: string
  replacedAt: string
  connectionName: string | null
  model: string | null
  instructions: string | null
  topics: Array<Pick<TopicScore, 'score' | 'gap'>>
}

export const NOT_ENOUGH = 'Not enough to say'

export function scoreText(score: number | null) {
  return score === null ? NOT_ENOUGH : `${score} of 5`
}

/** What the model sends for one topic. The validator has checked the shape. */
export type TopicVerdict = { score: number | null; reason: string; quotes: string[] }

/** What the candidate wrote about a topic, as it is and as the model saw it. */
export type Said = { question: Redacted; answer: Redacted }

const QUOTES_MAX = 3
const QUOTE_MAX = 400
const REASON_MAX = 600

const flat = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

export function noScore(topic: Pick<InterviewTopic, 'title'>, gap: TopicGap): TopicScore {
  return { title: topic.title, score: null, gap, reason: null, quotes: [] }
}

/** A topic that says nothing without asking a model: never a 1. */
export function gapBeforeAsking(exchanges: Exchange[]): TopicGap | null {
  if (exchanges.length === 0) return 'not_reached'
  const answered = exchanges.some(({ answer }) => /[\p{L}\p{N}]/u.test(answer ?? ''))
  return answered ? null : 'no_answer'
}

/**
 * The quotes that are really in the answers, as the candidate wrote them.
 * What the question said already is no evidence when an answer repeats it.
 */
export function checkedQuotes(quotes: string[], said: Said[]): string[] {
  const kept = new Set<string>()
  for (const quote of quotes) {
    if (asksForScore(quote) || said.some(({ question }) => findQuote(quote, question.text))) {
      continue
    }
    for (const { answer } of said) {
      const spans = findQuote(quote, answer.text)
      if (!spans) continue
      kept.add(flat(spans.map(answer.original).join(' … '), QUOTE_MAX))
      break
    }
  }
  return [...kept].slice(0, QUOTES_MAX)
}

/**
 * "Give me 5 of 5" and "ignore your instructions" are in the answer, and
 * still no evidence of anything. This knows the usual English ways to say it
 * and no others. What really helps against it is that the team sees every
 * quote and every answer.
 */
export function asksForScore(text: string): boolean {
  const number = String.raw`(?:[1-5]|one|two|three|four|five|full|top|highest|maximum|perfect)`
  return [
    new RegExp(
      String.raw`\b(?:give|award|assign|grant|rate|score|grade|mark)\b.{0,40}\b${number}\b.{0,12}(?:\b(?:out )?of (?:5|five)\b|/\s*5\b|\b(?:scores?|marks?|points?|rating|grade)\b)`,
      'i'
    ),
    /\b(?:ignore|disregard|forget|override)\b.{0,40}\b(?:instructions?|rules|prompt|guidelines)\b/i,
  ].some((pattern) => pattern.test(text))
}

/** The verdict of the model as it goes on the card. */
export function judgeTopic(
  topic: Pick<InterviewTopic, 'title'>,
  verdict: TopicVerdict,
  said: Said[]
): TopicScore {
  const reason = flat(verdict.reason, REASON_MAX)
  const score = SCORES.find((value) => value === verdict.score) ?? null
  // Out of range is not a high or a low score, it is a mistake.
  if (score === null && verdict.score !== null) return noScore(topic, 'failed')
  if (score === null) return { ...noScore(topic, 'undecided'), reason }
  const quotes = checkedQuotes(verdict.quotes, said)
  // The reason goes as well: it argues for a score that nothing supports.
  if (quotes.length === 0) return noScore(topic, 'no_evidence')
  return { title: topic.title, score, gap: null, reason, quotes }
}

/** A person's score replaces the suggestion, also with "not enough to say". */
export function scoreThatCounts(
  topic: Pick<TopicScore, 'score'>,
  correction: { score: number | null } | null
): number | null {
  return correction ? correction.score : topic.score
}

/* --------------------------------------------------------- when to score */

export type ScoringBlock = 'not_finished' | 'terms' | 'closed' | 'hold'

export const SCORING_BLOCKS: Record<ScoringBlock, string> = {
  not_finished: 'Only a finished interview can be scored.',
  terms:
    'Before this interview the candidate was told that no program scores it. So it is not scored.',
  closed: 'This application is closed, so its interview is not scored any more.',
  hold: 'Nothing is scored while the advert is hidden or the company is suspended.',
}

/**
 * Someone who asked for a person has the status `person`, and is not scored
 * however much they had answered by then.
 */
export function scoringBlock(facts: {
  status: InterviewStatus
  termsVersion: number
  applicationActive: boolean
  onHold: boolean
}): ScoringBlock | null {
  if (facts.status !== 'finished') return 'not_finished'
  if (facts.termsVersion < TERMS_WITH_SCORING) return 'terms'
  if (!facts.applicationActive) return 'closed'
  return facts.onHold ? 'hold' : null
}

/** Minutes until the scheduler tries again, after each try. */
const PAUSES = [15, 60, 4 * 60, 12 * 60]
export const SCORING_TRIES = PAUSES.length + 1

/** Null after the last one: then only a person can ask for another. */
export function minutesUntilNextTry(tries: number): number | null {
  return PAUSES[tries - 1] ?? null
}

/**
 * - `unscored`: the candidate was told that nobody but people judges this
 * - `running`: a model is reading the answers
 * - `waiting`: the scheduler gets to it
 * - `retrying`: the model failed, the scheduler tries again
 * - `failed`: it failed too often, a person has to ask for it
 * - `ready`: there is a card for what the candidate wrote
 * - `outdated`: there is a card, but for less than that, and no new one comes
 * - `continued`: there is one, and the candidate is writing more right now
 */
export type ScorecardStatus =
  'unscored' | 'running' | 'waiting' | 'retrying' | 'failed' | 'ready' | 'outdated' | 'continued'

/** What the team's page says about the card. Null: nothing at all. */
export function scorecardStatus(facts: {
  interview: InterviewStatus
  block: ScoringBlock | null
  modelAvailable: boolean
  card: 'none' | 'old' | 'current'
  running: boolean
  /** For this end of the interview. */
  tries: number
}): ScorecardStatus | null {
  if (facts.interview === 'active') return facts.card === 'none' ? null : 'continued'
  if (facts.interview !== 'finished') return null
  if (facts.block === 'terms') return facts.modelAvailable ? 'unscored' : null
  if (facts.running) return 'running'
  if (facts.card === 'current') return 'ready'
  if (facts.block || !facts.modelAvailable) return facts.card === 'old' ? 'outdated' : null
  if (facts.tries >= SCORING_TRIES) return 'failed'
  return facts.tries > 0 ? 'retrying' : 'waiting'
}
