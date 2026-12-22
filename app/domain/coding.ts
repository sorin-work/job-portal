/**
 * The rules of a coding exercise: what a test is, when an output is right and
 * how long somebody has. The runner only says what a program printed; nobody
 * and nothing here says what that is worth.
 */

import {
  ABANDONED_AFTER_HOURS,
  GRACE_SECONDS,
  INVITATION_DAYS,
  type InterviewBlock,
} from './interview.js'

export { ABANDONED_AFTER_HOURS, GRACE_SECONDS, INVITATION_DAYS }

/** Each of them is also known to docker/code-runner/server.mjs. */
export const CODE_LANGUAGES = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  python: 'Python',
} as const
export type CodeLanguage = keyof typeof CODE_LANGUAGES
export const CODE_LANGUAGE_KEYS = Object.keys(CODE_LANGUAGES) as CodeLanguage[]

export const EXERCISE_MINUTES = { min: 10, max: 180, default: 60 }
export const EXERCISE_TEXT_MAX = 10_000
export const VISIBLE_TESTS = { min: 1, max: 10 }
export const HIDDEN_TESTS_MAX = 10
export const TEST_NAME_MAX = 80
/** For an input and for an output, in characters. */
export const TEST_TEXT_MAX = 4000
export const CODE_MAX = 20_000
/** What is kept of an output and of an error message. */
export const OUTPUT_KEPT = 4000
export const ERRORS_KEPT = 2000
/** One program and one test. */
export const TEST_TIMEOUT_MS = 5000
export const MAX_RUNS = 100

/**
 * Which version of the explanation before the start a candidate agreed to,
 * as for interviews. Raise it when the page says something new about what
 * happens to the code.
 */
export const EXERCISE_TERMS = 1

export type ExerciseTest = {
  name: string | null
  /** What the program reads from its standard input. */
  input: string
  /** What it has to print. */
  expected: string
}

export type ExerciseCopy = {
  text: string
  languages: CodeLanguage[]
  starters: Partial<Record<CodeLanguage, string>>
  visibleTests: ExerciseTest[]
  /** Never sent to a candidate, and neither is anything that came of them. */
  hiddenTests: ExerciseTest[]
  minutes: number
}

/** Reading the input is not what an exercise is about, so it is there already. */
export const DEFAULT_STARTERS: Record<CodeLanguage, string> = {
  javascript: `const input = require('node:fs').readFileSync(0, 'utf8')
const lines = input.trimEnd().split('\\n')

// Print the answer with console.log().
`,
  typescript: `import { readFileSync } from 'node:fs'

const input: string = readFileSync(0, 'utf8')
const lines: string[] = input.trimEnd().split('\\n')

// Print the answer with console.log().
`,
  python: `import sys

lines = sys.stdin.read().splitlines()

# Print the answer with print().
`,
}

export const DEFAULT_EXERCISE: ExerciseCopy = {
  text: `Every line of the input is a price in cents. Print the sum of all prices.

There may be no line at all. Then the sum is \`0\`.`,
  languages: [...CODE_LANGUAGE_KEYS],
  starters: { ...DEFAULT_STARTERS },
  visibleTests: [{ name: 'Three prices', input: '100\n250\n5\n', expected: '355' }],
  hiddenTests: [{ name: 'No price', input: '', expected: '0' }],
  minutes: EXERCISE_MINUTES.default,
}

/**
 * - `invited`: not started, or never started once `expires_at` has passed
 * - `active`: from the consent to the end
 * - `finished`: over, see the end reason
 * - `declined`: the candidate would rather show their work in another way
 */
export type AttemptStatus = 'invited' | 'active' | 'finished' | 'declined'
export type AttemptEnd = 'handed_in' | 'time' | 'abandoned'

export const ATTEMPT_ENDS: Record<AttemptEnd, string> = {
  handed_in: 'Handed in by the candidate.',
  time: 'The time ran out. This is the code as it was then.',
  abandoned: 'The candidate did not come back to finish it.',
}

/**
 * A run while the candidate works (`run`), or the tests of what was handed in
 * (`final`).
 *
 * - `waiting`: a final that still has to be run
 * - `running`: a request to the runner is under way
 * - `done`: there are results
 * - `unavailable`: the runner did not answer; this costs the candidate nothing
 * - `failed`: a final that was tried too often
 */
export type RunKind = 'run' | 'final'
export type RunStatus = 'waiting' | 'running' | 'done' | 'unavailable' | 'failed'

/** How a program ended, as the runner tells it. */
export const OUTCOMES = ['ok', 'error', 'timeout', 'memory', 'output', 'skipped'] as const
export type Outcome = {
  status: (typeof OUTCOMES)[number]
  stdout: string
  stderr: string
  ms: number
}

export type TestResult = {
  status: 'passed' | 'wrong' | Exclude<Outcome['status'], 'ok'>
  output: string
  errors: string
  ms: number
}

export const RESULT_LABELS: Record<TestResult['status'], string> = {
  passed: 'Passed',
  wrong: 'Another output',
  error: 'Stopped with an error',
  timeout: `Took longer than ${TEST_TIMEOUT_MS / 1000} seconds`,
  memory: 'Needed too much memory',
  output: 'Printed too much',
  skipped: 'Not run, the tests before took too long',
}

/**
 * Text from outside as it can be stored and shown: no control characters
 * (PostgreSQL refuses some, terminals act on others), no halves of a
 * character, and not longer than `max`.
 */
export function cleanText(text: string, max: number): string {
  const clean = text
    .replace(/\r\n?/g, '\n')
    // Colours and cursor movements, which are noise without their escape.
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
  const cut = clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
  return cut.toWellFormed()
}

/** Spaces at the end of a line and empty lines at the end do not matter. */
export function sameOutput(expected: string, actual: string): boolean {
  const lines = (text: string) =>
    text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.trimEnd())
      .join('\n')
      .trimEnd()
  return lines(expected) === lines(actual)
}

/**
 * What came of a test. The output is compared as it was, before it is cut: a
 * right answer must not become wrong because it is long.
 */
export function judge(test: ExerciseTest, outcome: Outcome): TestResult {
  const { status, stdout, stderr, ms } = outcome
  return {
    status: status !== 'ok' ? status : sameOutput(test.expected, stdout) ? 'passed' : 'wrong',
    output: cleanText(stdout, OUTPUT_KEPT),
    errors: cleanText(stderr, ERRORS_KEPT),
    ms,
  }
}

export function passedOf(results: TestResult[]) {
  return results.filter((result) => result.status === 'passed').length
}

/** Those left out are for interviews that no company asked for, and for what a model costs. */
export type ExerciseBlock = Exclude<InterviewBlock, 'not_offered' | 'paused'>

/** Why a candidate cannot go on right now. The rules are those of the interviews. */
export const EXERCISE_BLOCKS: Record<ExerciseBlock, string> = {
  closed: 'This application is closed, so its exercise is too.',
  hold: 'This exercise is on hold. Your code is saved, please come back later.',
  off: 'The company is not sending out this exercise at the moment.',
  unavailable: 'Coding exercises are not possible at the moment. Please come back later.',
}

/**
 * An exercise the team can offer once more: an invitation that ran out, or
 * one that ended without being handed in. The code is still there then, and
 * the clock starts anew.
 */
export function canSendAgain(
  attempt: { status: AttemptStatus; endReason: AttemptEnd | null; expiresAt: Date },
  now: Date
) {
  if (attempt.status === 'invited') return attempt.expiresAt <= now
  return attempt.status === 'finished' && attempt.endReason !== 'handed_in'
}
