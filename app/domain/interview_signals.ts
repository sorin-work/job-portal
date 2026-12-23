import { AWAY_SECONDS } from '#domain/answer_recording'
import { INTERVIEW_MINUTES } from '#domain/interview'

/**
 * How an interview answer was written, as facts next to the answer. Nothing
 * here judges: there is no threshold, no total and no comparison, and the
 * words are the same for every number, so that somebody who dictates, uses a
 * screen reader or types slowly does not stand out.
 *
 * All but the time comes from the candidate's browser. It can be missing or
 * made up, so it is a claim and is shown as one.
 */
export type AnswerSignals = {
  /** How long the question was open, by the clock of the server. */
  openSeconds: number | null
  firstTextSeconds: number | null
  pastedCharacters: number | null
  timesAway: number | null
}

/**
 * What a team gets of them. Not the times: somebody who has more time than
 * others would stand out by them, and that is nobody's business.
 */
export type TeamSignals = Pick<AnswerSignals, 'pastedCharacters' | 'timesAway'>

export function forTeam(signals: AnswerSignals | null | undefined): TeamSignals | null {
  if (!signals) return null
  const { pastedCharacters, timesAway } = signals
  return { pastedCharacters, timesAway }
}

const MOST_TIMES_AWAY = 999
/** The two clocks do not start in the same moment. */
const CLOCKS_APART = 5

/**
 * What the browser sent, as far as it can be true. Anything else is "not
 * recorded"; it is never a reason to refuse the answer.
 */
export function believable(
  sent: unknown,
  answer: { length: number; openSeconds: number | null }
): AnswerSignals {
  const claims = (typeof sent === 'object' && sent !== null ? sent : {}) as Record<string, unknown>
  const whole = (value: unknown, most: number) =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most
      ? (value as number)
      : null
  const { openSeconds } = answer
  const longest = openSeconds ?? INTERVIEW_MINUTES.max * 60
  const first = whole(claims.firstTextSeconds, longest + CLOCKS_APART)
  return {
    openSeconds,
    firstTextSeconds: first === null ? null : Math.min(first, longest),
    pastedCharacters: whole(claims.pastedCharacters, answer.length),
    timesAway: whole(claims.timesAway, MOST_TIMES_AWAY),
  }
}

const number = (value: number) => value.toLocaleString('en-US')

/** Rounded on purpose: seconds would look like a measurement of the person. */
function duration(seconds: number): string {
  if (seconds < 10) return 'less than 10 seconds'
  if (seconds < 55) return `about ${Math.round(seconds / 10) * 10} seconds`
  const minutes = Math.max(1, Math.round(seconds / 60))
  return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

/**
 * The facts about one answer in words. What is missing is named as not
 * recorded, so that nobody takes it for a zero. What a team is not told is
 * not mentioned at all.
 */
export function describeSignals(
  signals: TeamSignals & Partial<AnswerSignals>,
  characters: number
): string[] {
  const { openSeconds, firstTextSeconds, pastedCharacters, timesAway } = signals
  const facts: string[] = []
  const missing: string[] = []

  if (openSeconds === null) missing.push('the time')
  else if (openSeconds !== undefined)
    facts.push(`The question was open for ${duration(openSeconds)}.`)

  if (firstTextSeconds === null) missing.push('the first text')
  else if (firstTextSeconds !== undefined)
    facts.push(`The first text came after ${duration(firstTextSeconds)}.`)

  if (pastedCharacters === null) missing.push('pasted text')
  else facts.push(`${number(pastedCharacters)} of ${number(characters)} characters pasted.`)

  if (timesAway === null) missing.push('leaving the page')
  else {
    const times = timesAway === 1 ? 'once' : `${number(timesAway)} times`
    facts.push(`The page was in the background ${times}.`)
  }

  if (missing.length) facts.push(`Not recorded: ${missing.join(', ')}.`)
  return facts
}

/**
 * For the candidate, before the start. A change of it raises INTERVIEW_TERMS.
 * A general interview has no company yet, so there it is null.
 */
export function signalsNotice(company: string | null): string {
  const readers = company
    ? `The team of ${company} sees the last two numbers next to your answer, and so do you. `
    : 'The teams of the companies you attach the interview to see the last two numbers next to your answer, and so do you. '
  return (
    'For each answer: how long the question was open, when the first text came, how many characters were pasted, ' +
    `and how often this page was in the background for more than ${AWAY_SECONDS} seconds. ` +
    'No camera, no pictures of your screen, and not which keys you press, what you do elsewhere or where a pasted text came from. ' +
    readers +
    'The two times only you see. ' +
    'All of this goes to no AI model and is no part of a score. ' +
    'You may dictate, use a screen reader or any other aid, take your time, or write in another program and paste: you do not have to explain it.'
  )
}

/** For the team, always next to the facts and the same for everybody. */
export const HOW_TO_READ_SIGNALS =
  'The lines under the answers say how an answer was written, not how good it is or who wrote it. ' +
  "It comes from the candidate's browser, which can leave it out, get it wrong or be made to send anything. " +
  'How long an answer took is not shown, because it depends on many things that have nothing to do with the job. ' +
  'All of this is ordinary: a draft written in another program and pasted, dictation that puts in whole paragraphs or pastes them, ' +
  'a program that helps with slow typing, a screen reader that opens another window, a page left for a note, a dictionary or a phone call. ' +
  'If you want to know more about an answer, ask the candidate.'

/** For the team, when the candidate had not been told. */
export const NO_SIGNALS_AGREED =
  'Nothing was recorded about how the answers were written, because the candidate was not told about it before the start.'
