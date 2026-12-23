/**
 * Questions about an advert, to a model and to the team: what both sides and
 * the pages need to know. What a model may answer is in advert_answers.ts.
 */

export const QUESTION_LIMITS = {
  question: { min: 5, max: 300 },
  /** Of the team, and as published on the advert. */
  answer: { min: 2, max: 800 },
  /** Published on one advert. All of them are read with every question. */
  published: 20,
  /** Waiting for an answer: of one person, and in all, on one advert. */
  openEach: 3,
  open: 50,
}

/** Of a company's monthly AI budget visitors can use this much, and hiring keeps the rest. */
export const BUDGET_SHARE = 0.25

/** Days after which a question that is over is deleted, with who asked it. */
export const KEEP_QUESTIONS_DAYS = 180

export const SOURCES = {
  advert: 'From the advert',
  company: 'From what the company says about itself',
  answers: 'From an answer of the company on this page',
} as const

export type Source = keyof typeof SOURCES

/** What nothing on this page may answer, whatever a model would say. */
export type Untold = 'chances' | 'applicants'

/* ---------------------------------------------------- questions to the team */

/**
 * - `open`: waits for the team
 * - `answered`
 * - `set_aside`: the team will not answer it
 * - `ended`: the advert closed before anybody did
 */
export type QuestionState = 'open' | 'answered' | 'set_aside' | 'ended'

export function questionState(
  question: { answeredAt: unknown; setAsideAt: unknown; endedAt: unknown },
  advertIsOpen: boolean
): QuestionState {
  if (question.answeredAt) return 'answered'
  if (question.setAsideAt) return 'set_aside'
  // The clean-up writes it down some minutes later.
  return question.endedAt || !advertIsOpen ? 'ended' : 'open'
}
