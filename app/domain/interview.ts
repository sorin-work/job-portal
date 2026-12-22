/**
 * The rules of a written interview: which topic is next, when to follow up,
 * when it is over. The model writes the words and says whether an answer was
 * vague; everything that decides whether there is another question is here,
 * so no model can go on for ever or stop after one.
 */

export const INTERVIEW_TOPICS = { min: 3, max: 8 }
/** Minutes. Only the time in which a question waits for its answer counts. */
export const INTERVIEW_MINUTES = { min: 10, max: 90, default: 30 }
export const INTERVIEW_QUESTIONS = { min: 3, max: 25, default: 12 }
export const FOLLOW_UPS_PER_TOPIC = 2
export const INTERVIEW_ANSWER_MAX = 4000
export const INTERVIEW_QUESTION_MAX = 1000

/** How long an invitation can be taken up. */
export const INVITATION_DAYS = 14
/**
 * A started interview nobody comes back to is closed after this and its time
 * limit. It only matters while no question is open, for example because the
 * model was down.
 */
export const ABANDONED_AFTER_HOURS = 24
/** An answer sent this long after the time is up still counts. */
export const GRACE_SECONDS = 60
/** With less than this left there is no point in opening another question. */
export const MIN_SECONDS_FOR_QUESTION = 30

/**
 * Which version of the explanation before the start a candidate agreed to.
 * The first one said that no program scores them, and that stays true for
 * everyone who read it. Raise the number when the page says something new
 * about what happens to the answers.
 */
export const INTERVIEW_TERMS = 5
/** The first version that says that a model may suggest scores. */
export const TERMS_WITH_SCORING = 2
/** The first version that says what is recorded about how an answer is written. */
export const TERMS_WITH_SIGNALS = 3
/** The first version that says what happens to a spoken answer. */
export const TERMS_WITH_RECORDING = 4
/** The first version that says that the company may use a model of its own. */
export const TERMS_WITH_OWN_MODEL = 5
/**
 * The first version with an explanation for general interviews, whose readers
 * the candidate picks.
 */
export const TERMS_WITH_GENERAL = 5

/**
 * The version a page says that it showed. One that was open during an update
 * showed an earlier one, and that is what was agreed to. A page that says
 * nothing is from before there were versions: that was the first.
 */
export function agreedTerms(sent: unknown): number {
  const known =
    Number.isInteger(sent) && (sent as number) >= 1 && (sent as number) <= INTERVIEW_TERMS
  return known ? (sent as number) : 1
}

export type InterviewTopic = {
  title: string
  /** For the team and for scoring. Neither the candidate nor the interviewing model gets it. */
  lookFor: string | null
}

/** What an interview keeps of the guide when it starts. */
export type InterviewGuideCopy = {
  introduction: string | null
  topics: InterviewTopic[]
  minutes: number
  maxQuestions: number
}

export const DEFAULT_GUIDE: InterviewGuideCopy = {
  introduction: null,
  topics: [
    {
      title: 'Experience with the main tasks of this job',
      lookFor: 'A concrete example, and what their own part in it was.',
    },
    {
      title: 'A difficult problem at work and how it was solved',
      lookFor: 'How they found the cause, and what they would do differently now.',
    },
    {
      title: 'Working with other people',
      lookFor: 'How they deal with disagreement and how they share what they know.',
    },
  ],
  minutes: INTERVIEW_MINUTES.default,
  maxQuestions: INTERVIEW_QUESTIONS.default,
}

/**
 * - `invited`: not started, or never started once `expires_at` has passed
 * - `active`: from the consent to the end
 * - `finished`: over, see the end reason
 * - `person`: the candidate would rather talk to a person
 */
export type InterviewStatus = 'invited' | 'active' | 'finished' | 'person'

/**
 * - `complete`: every topic was reached or the questions are used up
 * - `time`: the clock ran out
 * - `abandoned`: the candidate did not come back
 * - `technical`: the model failed too often
 */
export type InterviewEnd = 'complete' | 'time' | 'abandoned' | 'technical'

export const INTERVIEW_ENDS: Record<InterviewEnd, string> = {
  complete: 'All topics were covered.',
  time: 'The time ran out.',
  abandoned: 'The candidate did not come back to finish it.',
  technical: 'It stopped for a technical reason, not because of the candidate.',
}

export type AskedQuestion = { topic: number; followUp: boolean }

export type TurnPlan =
  | { kind: 'end'; reason: 'complete' | 'time' }
  /** The next question opens this topic, whatever the last answer was. */
  | { kind: 'ask'; topic: number }
  /** A follow-up is allowed: the model says whether the last answer was vague. */
  | { kind: 'judge'; topic: number; next: number | null }

/**
 * What happens after the last answer. A follow-up is only possible while
 * enough questions are left to reach every topic that is still to come.
 */
export function planTurn(input: {
  topics: number
  maxQuestions: number
  asked: AskedQuestion[]
  secondsLeft: number
  /** Off for a model that cannot answer in the form the judgement needs. */
  followUps?: boolean
}): TurnPlan {
  const last = input.asked.at(-1)
  if (!last) return { kind: 'ask', topic: 0 }

  const next = last.topic + 1
  const toCome = Math.max(0, input.topics - next)
  const left = input.maxQuestions - input.asked.length
  if (left <= 0) return { kind: 'end', reason: 'complete' }

  const followUps = input.asked.filter((q) => q.followUp && q.topic === last.topic).length
  const mayFollowUp = input.followUps !== false && followUps < FOLLOW_UPS_PER_TOPIC && left > toCome
  if (toCome === 0 && !mayFollowUp) return { kind: 'end', reason: 'complete' }
  if (input.secondsLeft < MIN_SECONDS_FOR_QUESTION) return { kind: 'end', reason: 'time' }

  const following = toCome > 0 ? next : null
  return mayFollowUp
    ? { kind: 'judge', topic: last.topic, next: following }
    : { kind: 'ask', topic: next }
}

/** What the model says about the last answer. */
export type TurnVerdict = { vague: boolean; followUp?: string | null; next?: string | null }

export type TurnResult =
  | { kind: 'end' }
  /** Without a text the question still has to be asked for. */
  | { kind: 'question'; topic: number; followUp: boolean; text: string | null }

/**
 * The verdict turned into the next step. Null stands for a model whose
 * verdict could not be used: the interview goes on with the next topic.
 */
export function resolveTurn(
  plan: Extract<TurnPlan, { kind: 'judge' }>,
  verdict: TurnVerdict | null
): TurnResult {
  const followUp = cleanQuestion(verdict?.followUp ?? '')
  if (verdict?.vague && followUp) {
    return { kind: 'question', topic: plan.topic, followUp: true, text: followUp }
  }
  if (plan.next === null) return { kind: 'end' }
  const text = cleanQuestion(verdict?.next ?? '')
  return { kind: 'question', topic: plan.next, followUp: false, text: text || null }
}

/**
 * A question as it goes on the page: small models like to announce it, quote
 * it or go on for pages. Empty when there are no words in it, such as the
 * "..." of the example they were given.
 */
export function cleanQuestion(text: string): string {
  let out = text
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  out = out.replace(/^(\*\*)?(next |follow-up )?question( \d+)?\s*:(\*\*)?\s*/i, '')
  const quoted = /^(["“'])([^"“”]+)(["”'])$/.exec(out)
  if (quoted) out = quoted[2]
  out = out.trim()
  if (!/\p{L}/u.test(out)) return ''
  return out.length > INTERVIEW_QUESTION_MAX
    ? `${out.slice(0, INTERVIEW_QUESTION_MAX - 1).trimEnd()}…`
    : out
}

/**
 * How often a question may be asked for before the interview stops. Enough
 * for a model that fails every other time, and the end of one that always does.
 */
export function maxTurns(maxQuestions: number) {
  return maxQuestions * 2 + 8
}

/**
 * The clock. It runs from the moment a question is there until its answer is,
 * so nobody pays for a slow model or for one that is down.
 */
export function secondsLeft(
  clock: { minutes: number; secondsUsed: number; questionOpenedAt: Date | null },
  now: Date
): number {
  const open = clock.questionOpenedAt
    ? Math.max(0, (now.getTime() - clock.questionOpenedAt.getTime()) / 1000)
    : 0
  return clock.minutes * 60 - clock.secondsUsed - open
}

/**
 * Whether a started interview is over without anybody having said so, and
 * since when. Null while it can go on.
 */
export function overdue(
  interview: {
    minutes: number
    secondsUsed: number
    questionOpenedAt: Date | null
    expiresAt: Date
  },
  now: Date
): { reason: 'time' | 'abandoned'; at: Date } | null {
  if (interview.questionOpenedAt) {
    const left = secondsLeft(interview, now)
    return left < -GRACE_SECONDS
      ? { reason: 'time', at: new Date(now.getTime() + left * 1000) }
      : null
  }
  return interview.expiresAt <= now ? { reason: 'abandoned', at: interview.expiresAt } : null
}

/** Why a candidate cannot go on right now, although nothing is over. */
export type InterviewBlock = 'closed' | 'hold' | 'off' | 'not_offered' | 'unavailable' | 'paused'

export const INTERVIEW_BLOCKS: Record<InterviewBlock, string> = {
  closed: 'This application is closed, so its interview is too.',
  hold: 'This interview is on hold. Nothing you wrote is lost, please come back later.',
  off: 'The company is not holding interviews for this job at the moment.',
  // For a general interview, which no company holds.
  not_offered: 'This interview is not offered at the moment.',
  unavailable: 'Interviews are not possible at the moment. Please come back later.',
  // The company's budget. Nothing the candidate can do, so nothing about it.
  paused:
    'New interviews are paused until the beginning of next month at the latest. Your invitation stays open until after that, so please come back then.',
}

/**
 * - A withdrawn, rejected or filled application has no interview any more.
 * - A suspended company or a hidden advert must not collect more answers.
 * - A guide that is switched off stops what has not started. A running
 *   interview keeps its own copy and goes on. A budget that is used up does
 *   the same.
 * - A closed or expired advert changes nothing: it stops new applications, and
 *   the interviews are about those that are there.
 */
export function interviewBlock(facts: {
  started: boolean
  applicationActive: boolean
  onHold: boolean
  guideEnabled: boolean
  modelAvailable: boolean
  budgetReached?: boolean
}): Exclude<InterviewBlock, 'not_offered'> | null {
  if (!facts.applicationActive) return 'closed'
  if (facts.onHold) return 'hold'
  if (facts.started) return null
  if (!facts.guideEnabled) return 'off'
  if (!facts.modelAvailable) return 'unavailable'
  return facts.budgetReached ? 'paused' : null
}

/**
 * An interview the team can offer once more: an invitation that ran out, or
 * an interview that ended before it was complete. It goes on where it
 * stopped, with a new clock. Someone who asked for a person is not asked again.
 */
export function canInviteAgain(
  interview: { status: InterviewStatus; endReason: InterviewEnd | null; expiresAt: Date },
  now: Date
) {
  if (interview.status === 'invited') return interview.expiresAt <= now
  return interview.status === 'finished' && interview.endReason !== 'complete'
}

/** Problems of a guide that a single field cannot show. */
export function guideProblem(guide: { topics: unknown[]; maxQuestions: number }): string | null {
  return guide.maxQuestions < guide.topics.length ? 'Allow at least one question per topic.' : null
}

/** "24:05", or "1:02:09" for the long ones. */
export function clockText(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds))
  const two = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  return hours > 0 ? `${hours}:${two(minutes)}:${two(total % 60)}` : `${minutes}:${two(total % 60)}`
}
