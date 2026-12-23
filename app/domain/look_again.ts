import type { ApplicationStatus } from '#models/application'
import { isActive } from '#domain/pipeline'
import {
  NOT_ENOUGH,
  SCORE_MEANINGS,
  scoreThatCounts,
  type Score,
  type TopicGap,
  type TopicScore,
} from '#domain/scorecard'

/**
 * What a candidate reads about how their interview was judged, and the rules
 * for asking a person to look at it again.
 */

/** Days to ask in, from the decision or from the day the company showed it. */
export const ASK_WITHIN_DAYS = 30
/** Days the company has for its answer. */
export const ANSWER_WITHIN_DAYS = 14
/** The company is reminded this many days before that, and once after it. */
export const REMIND_DAYS_BEFORE = 3

export const LOOK_AGAIN_TEXT = {
  reason: { min: 10, max: 2000 },
  answer: { min: 20, max: 3000 },
}

const DAY = 24 * 60 * 60 * 1000
const plusDays = (at: Date, days: number) => new Date(at.getTime() + days * DAY)

/**
 * While an application is open a scorecard is the company's own working paper.
 * The candidate reads it once the company shows it, or once nothing is left to
 * decide. An application that is opened again is open again.
 */
export function isShown(facts: { status: ApplicationStatus; released: boolean }) {
  return facts.released || !isActive(facts.status)
}

/**
 * Until when they can ask. A decision after the company showed it starts the
 * time again. Null when nobody would be left to look: whoever withdrew has
 * ended it themselves.
 */
export function askUntil(facts: {
  status: ApplicationStatus
  releasedAt: Date | null
  endedAt: Date | null
}): Date | null {
  if (facts.status === 'withdrawn') return null
  const ended = isActive(facts.status) ? null : facts.endedAt
  const since = Math.max(facts.releasedAt?.getTime() ?? 0, ended?.getTime() ?? 0)
  return since ? plusDays(new Date(since), ASK_WITHIN_DAYS) : null
}

export function answerDue(askedAt: Date) {
  return plusDays(askedAt, ANSWER_WITHIN_DAYS)
}

/**
 * - `open`: the company still has time
 * - `late`: it does not, and can still answer
 * - `answered`
 * - `ended`: the candidate withdrew before there was an answer
 */
export type LookAgainState = 'open' | 'late' | 'answered' | 'ended'

export function lookAgainState(
  facts: { status: ApplicationStatus; dueAt: Date; answeredAt: Date | null },
  now: Date
): LookAgainState {
  if (facts.answeredAt) return 'answered'
  if (facts.status === 'withdrawn') return 'ended'
  return facts.dueAt <= now ? 'late' : 'open'
}

/** What the company has to be told now. Each is told once. */
export function reminderFor(
  request: { dueAt: Date; remindedAt: Date | null; lateToldAt: Date | null },
  now: Date
): 'soon' | 'late' | null {
  if (request.dueAt <= now) return request.lateToldAt ? null : 'late'
  if (request.remindedAt || request.lateToldAt) return null
  return plusDays(now, REMIND_DAYS_BEFORE) >= request.dueAt ? 'soon' : null
}

/** Topics (by index) whose score is a different one now. */
export function changedTopics(before: Array<number | null>, now: Array<number | null>): number[] {
  return now.flatMap((score, topic) => (score === (before[topic] ?? null) ? [] : [topic]))
}

/** TOPIC_GAPS is written for the team; this says the same to the candidate. */
const GAPS: Record<TopicGap, string> = {
  not_reached: 'The interview ended before this topic, so there is nothing to judge.',
  no_answer: 'You did not write anything about it, so there is nothing to judge.',
  undecided: 'The AI model found too little in your answers to say anything.',
  no_evidence:
    'The AI model could not support what it suggested with a quote from your answers, so it was left out.',
  failed: 'The AI model gave nothing usable about this topic. That says nothing about you.',
}

export type JudgedTopic = {
  title: string
  /** What the score that counts stands for, in words. */
  words: string
  note: string | null
  /** What a person did with the suggestion, if anybody did something. */
  person: 'changed' | 'confirmed' | null
  /** The candidate's own sentences, which the model relied on. */
  quotes: string[]
}

/**
 * One topic for the candidate, and all of it: no number, no name, not the
 * reason of the model, which nobody has checked, and not what the team wrote
 * next to a correction for itself.
 */
export function judgedTopic(
  topic: TopicScore,
  correction: { score: number | null } | null
): JudgedTopic {
  const score = scoreThatCounts(topic, correction)
  const person = correction && (correction.score === topic.score ? 'confirmed' : 'changed')
  return {
    title: topic.title,
    words: score === null ? NOT_ENOUGH : SCORE_MEANINGS[score as Score],
    note: topic.gap && person !== 'changed' ? GAPS[topic.gap] : null,
    person,
    quotes: topic.quotes,
  }
}
