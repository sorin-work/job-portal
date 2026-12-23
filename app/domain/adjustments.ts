/**
 * More time and breaks, for everything with a clock: written and spoken
 * interviews, general ones, skill tests, coding exercises and video answers.
 *
 * That somebody asks for more time can point to a disability. It is granted
 * at once, nobody is asked for a reason, and nobody but the candidate hears
 * of it: not the company, not an AI model, not a score.
 */

/**
 * A half more or double. Those are what exams usually grant, and with limits
 * of 10 to 90 minutes a quarter more is too little to help. Two choices also
 * keep it a click and not an estimate of oneself.
 */
export const MORE_TIME = ['none', 'half', 'double'] as const
export type MoreTime = (typeof MORE_TIME)[number]

const FACTORS: Record<MoreTime, number> = { none: 1, half: 1.5, double: 2 }

export const MORE_TIME_LABELS: Record<MoreTime, string> = {
  none: 'The usual time',
  half: 'Half as much again',
  double: 'Double the time',
}

/**
 * The time somebody has. The only place that knows; everything with a clock
 * asks here when it starts and keeps the answer, so that a later change does
 * not move a running clock. The unit is that of the limit.
 */
export function timeFor(limit: number, choice: MoreTime): number {
  return Math.ceil(limit * FACTORS[choice])
}

/** What a page sent, or null when it said nothing that can be used. */
export function moreTimeFrom(sent: unknown): MoreTime | null {
  return MORE_TIME.includes(sent as MoreTime) ? (sent as MoreTime) : null
}

/* ---------------------------------------------------------------- breaks */

/**
 * In a test or an exercise everything is on the page from the start, so a
 * break is also time to think and to look things up. It hides the page and
 * has a limit: half of the usual time and never more than this, in as many
 * pieces as somebody likes. The same for everybody, with more time or
 * without. An interview needs no such limit: its breaks are between two
 * questions, and the next one is not written before they are back.
 */
export const BREAK_MINUTES_MAX = 30
/** Less than this is not worth a break. */
export const BREAK_SECONDS_MIN = 10

export function breakSeconds(minutes: number): number {
  return Math.min(BREAK_MINUTES_MAX * 60, Math.floor(minutes * 30))
}

export type Breaks = {
  /** The end of the break, when nobody comes back earlier. */
  breakUntil: Date | null
  /** With all of the break that runs now. */
  breakSecondsUsed: number
}

export function isOnBreak({ breakUntil }: Pick<Breaks, 'breakUntil'>, now: Date): boolean {
  return breakUntil !== null && breakUntil > now
}

/** What is left for another break; `minutes` is the usual limit. */
export function breakSecondsLeft(minutes: number, { breakSecondsUsed }: Breaks): number {
  const left = breakSeconds(minutes) - breakSecondsUsed
  return left < BREAK_SECONDS_MIN ? 0 : left
}

/** What somebody who comes back now did not use of a running break. */
export function unusedBreakSeconds({ breakUntil }: Pick<Breaks, 'breakUntil'>, now: Date): number {
  if (!breakUntil) return 0
  return Math.max(0, Math.floor((breakUntil.getTime() - now.getTime()) / 1000))
}

/* ------------------------------------------------------ a person instead */

/**
 * What a company can answer to "I would rather talk to a person", besides
 * offering a talk: it is in touch already, or it has to be the interview.
 */
export const PERSON_ANSWERS = ['contacted', 'interview'] as const
export type PersonAnswer = (typeof PERSON_ANSWERS)[number]

/** The team is reminded once, when nobody has answered for this long. */
export const PERSON_REMINDER_DAYS = 3
