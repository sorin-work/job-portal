import { GENERAL_FIELDS, GENERAL_FIELD_LABELS, type GeneralField } from './general_interview.js'

/**
 * A practice interview: three questions about one topic, with remarks after
 * each answer. No company knows about it, and nothing that is said in it is
 * stored. What the models are told is in practice_prompt.ts.
 */
export const PRACTICE_QUESTIONS = 3
/** For all of them. Only the page keeps this clock: nothing hangs on it. */
export const PRACTICE_MINUTES = 15
/** When the operator does not say, see PRACTICE_PER_MONTH. */
export const PRACTICE_PER_MONTH_DEFAULT = 3
/** After this the page cannot go on with one. */
export const PRACTICE_HOURS = 3
/**
 * How often one practice may ask the models. It needs four steps; the rest
 * is for trying again. Without it an old page could be sent back for ever.
 */
export const PRACTICE_REQUESTS_MAX = 12
/**
 * A candidate can make a model refuse with what they write. So many times a
 * month that is taken for a fault of the model all the same.
 */
export const PRACTICE_DOUBTFUL_MAX = 3

export type PracticeField = GeneralField | 'any'
export const PRACTICE_FIELDS: readonly PracticeField[] = ['any', ...GENERAL_FIELDS]
export const PRACTICE_FIELD_LABELS: Record<PracticeField, string> = {
  any: 'Any kind of work',
  ...GENERAL_FIELD_LABELS,
}

/** For people whose work is in none of the fields. */
export const PRACTICE_ANY_TOPICS = [
  'The main tasks of your work, now or in your last job',
  'A difficult problem at work and how you solved it',
  'Working with other people',
  'Something you learned in the last year',
]

export type PracticeTopics = { field: PracticeField; label: string; topics: string[] }

export type PracticeBlock = 'off' | 'unavailable' | 'budget' | 'used'

export const PRACTICE_BLOCKS: Record<PracticeBlock, string> = {
  off: 'This site does not offer practice interviews.',
  unavailable:
    'Practice interviews are not possible at the moment, because no AI model is set up for them. Nothing was counted.',
  budget:
    'The money this site sets aside for practice interviews is used up for this month. Nothing was counted. Please come back next month.',
  used: 'You have used all your practice interviews of this month.',
}

export function practiceBlock(facts: {
  perMonth: number
  available: boolean
  budgetReached: boolean
  used: number
}): PracticeBlock | null {
  if (facts.perMonth <= 0) return 'off'
  if (!facts.available) return 'unavailable'
  if (facts.used >= facts.perMonth) return 'used'
  return facts.budgetReached ? 'budget' : null
}

/** What was said so far. The answer to the last question is null while it is open. */
export type PracticeExchange = { question: string; answer: string | null }
export type Practice = { field: PracticeField; topic: string; exchanges: PracticeExchange[] }

export type Remarks = { clear: string; missing: string }

const REMARK_MAX = 700
const NUMBER = /\d+(?:[.,]\d+)*/g
/** "4/5", "8 out of 10", "four out of five". */
const RATIO =
  /\d\s*\/\s*(5|10|100)\b|\bout of (5|10|100|five|ten|a hundred)\b|\d\s*(von|sur|de|su|din|van)\s+(5|10|100)\b/i
/** What a remark must not be about, unless the conversation is. */
const OFF_LIMITS =
  /\b(scores?|scored|rating|grades?|graded|grammar|grammatical|spelling|typos?|accent|fluent|fluency|native speaker|language skills|your english|get the job|got the job|be hired|your chances)\b/gi

/**
 * A remark as it goes on the page. The model is told what not to write;
 * this drops the sentences in which it did so all the same: a score in
 * whatever words, a number nobody mentioned, language skills, the chances of
 * getting a job. The words are English only and the list is not complete.
 */
export function cleanRemark(text: string, said: string): string {
  const numbers = new Set(said.match(NUMBER))
  const spoken = said.toLowerCase()
  const kept = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter(
      (sentence) =>
        /\p{L}/u.test(sentence) &&
        !RATIO.test(sentence) &&
        (sentence.match(NUMBER) ?? []).every((number) => numbers.has(number)) &&
        (sentence.match(OFF_LIMITS) ?? []).every((word) => spoken.includes(word.toLowerCase()))
    )
    .join(' ')
  return kept.length > REMARK_MAX ? `${kept.slice(0, REMARK_MAX - 1).trimEnd()}…` : kept
}

/** Both can be empty: the model had nothing to say, or nothing that can be shown. */
export function cleanRemarks(
  sent: { clear?: string | null; missing?: string | null },
  practice: Practice
): Remarks {
  const said = [
    practice.topic,
    ...practice.exchanges.flatMap(({ question, answer }) => [question, answer ?? '']),
  ].join('\n')
  return {
    clear: cleanRemark(sent.clear ?? '', said),
    missing: cleanRemark(sent.missing ?? '', said),
  }
}
