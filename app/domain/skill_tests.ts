/**
 * Skill tests: drawing the questions, counting, and when somebody may try
 * again. The clock and the right answers stay on the server; nothing in
 * here decides what a page gets, see app/presenters/skill_test_presenter.ts.
 *
 * A result that is not a pass is nobody's business but the candidate's.
 * Whatever is made for others knows passed tests that are shown, and does
 * not tell "none", "failed" and "kept private" apart.
 */

export const SKILL_TEST_QUESTIONS = { min: 5, max: 40, default: 10 } as const
export const SKILL_TEST_MINUTES = { min: 2, max: 90, default: 10 } as const
export const SKILL_TEST_PASS_PERCENT = { min: 50, max: 100, default: 70 } as const

export const SKILL_QUESTION_LIMITS = {
  prompt: 2000,
  option: 300,
  options: { min: 2, max: 8 },
  /** In one bank, retired ones included. */
  perBank: 500,
} as const

/** Days between a test that was not passed and the next try. */
export const SKILL_TEST_WAIT_DAYS = 30
/** A pass can be renewed this long before it runs out, so nothing lapses. */
export const SKILL_TEST_RENEW_DAYS = 30

/**
 * Answers are taken this long after the end, for what was on its way when
 * the clock on the page reached zero.
 */
export const SKILL_TEST_GRACE_SECONDS = 15

export type SkillQuestionOption = { text: string; right: boolean }
export type SkillQuestionInput = { prompt: string; options: SkillQuestionOption[] }

/**
 * A question as one candidate got it. Kept with the attempt, so an edit of
 * the bank changes neither what they see nor how it is counted.
 */
export type DrawnQuestion = {
  id: number
  prompt: string
  options: string[]
  /** Indexes into the options. Never leaves the server. */
  right: number[]
}

/** What was ticked per question, as indexes; null for no answer. */
export type SkillTestAnswers = Array<number[] | null>

/**
 * `interrupted`: the time ran out while the page was not connected. It does
 * not count, see endOfAttempt.
 */
export type SkillTestStatus = 'running' | 'passed' | 'failed' | 'interrupted'

/** What is wrong with a question, for the form and the import. */
export function questionProblem(question: SkillQuestionInput): string | null {
  const { prompt, options } = question
  const { min, max } = SKILL_QUESTION_LIMITS.options
  if (!prompt.trim()) return 'The question is empty.'
  if (prompt.length > SKILL_QUESTION_LIMITS.prompt) {
    return `Keep the question under ${SKILL_QUESTION_LIMITS.prompt} characters.`
  }
  if (options.length < min || options.length > max) return `Give ${min} to ${max} answers.`
  if (options.some((option) => !option.text.trim())) return 'An answer is empty.'
  if (options.some((option) => option.text.length > SKILL_QUESTION_LIMITS.option)) {
    return `Keep each answer under ${SKILL_QUESTION_LIMITS.option} characters.`
  }
  if (new Set(options.map((option) => option.text.trim())).size < options.length) {
    return 'Two answers are the same.'
  }
  if (!options.some((option) => option.right)) return 'Mark at least one answer as right.'
  if (options.every((option) => option.right)) return 'At least one answer has to be wrong.'
  return null
}

/** Two questions with the same key are the same question typed twice. */
export function questionKey(prompt: string) {
  return prompt.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** How many right answers a pass takes. */
export function neededRight(questions: number, passPercent: number) {
  return Math.ceil((questions * passPercent) / 100)
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/**
 * Draws a test. Questions the candidate has not had come first; when the
 * bank has too few of those, the ones they had longest ago fill it up.
 * `earlier` has the question ids of their attempts, newest first.
 */
export function drawQuestions<T extends { id: number }>(
  bank: T[],
  earlier: number[][],
  count: number,
  random: () => number = Math.random
): T[] {
  const lastHad = new Map<number, number>()
  earlier.forEach((ids, ago) => {
    for (const id of ids) if (!lastHad.has(id)) lastHad.set(id, ago)
  })
  const age = (question: T) => lastHad.get(question.id) ?? earlier.length
  const picked = shuffled(bank, random)
    .sort((a, b) => age(b) - age(a))
    .slice(0, count)
  // Again, or repeated questions would always stand at the end.
  return shuffled(picked, random)
}

/** The copy for the attempt, with the answers in an order of its own. */
export function drawnQuestion(
  question: SkillQuestionInput & { id: number },
  random: () => number = Math.random
): DrawnQuestion {
  const options = shuffled(question.options, random)
  return {
    id: question.id,
    prompt: question.prompt,
    options: options.map((option) => option.text),
    right: options.flatMap((option, index) => (option.right ? [index] : [])),
  }
}

/** Whether to tick one answer or several. */
export function hasSeveralRight(question: Pick<DrawnQuestion, 'right'>) {
  return question.right.length > 1
}

/**
 * Puts what a page sent into the answers. Null when it does not fit the
 * questions: another number of them, an answer that is not there, or two
 * ticks where one is asked for.
 */
export function withAnswers(
  questions: DrawnQuestion[],
  answers: SkillTestAnswers,
  sent: Array<{ question: number; choices: number[] }>
): SkillTestAnswers | null {
  const next = questions.map((_, index) => answers[index] ?? null)
  for (const { question: index, choices } of sent) {
    const question = questions[index]
    if (!question) return null
    const ticked = [...new Set(choices)].sort((a, b) => a - b)
    if (ticked.some((choice) => question.options[choice] === undefined)) return null
    if (ticked.length > 1 && !hasSeveralRight(question)) return null
    next[index] = ticked.length ? ticked : null
  }
  return next
}

/** A question counts when exactly the right answers are ticked. */
export function countRight(questions: DrawnQuestion[], answers: SkillTestAnswers) {
  return questions.filter((question, index) => {
    const ticked = answers[index]
    return (
      !!ticked &&
      ticked.length === question.right.length &&
      question.right.every((choice) => ticked.includes(choice))
    )
  }).length
}

/**
 * How an attempt ends. A page that is connected hands in by itself when the
 * time is up. So a test that nobody handed in was cut off, and if questions
 * were left open, that must not cost the candidate thirty days: it does not
 * count, and they can start again with other questions. Only once per
 * waiting time, or closing the page would be a way to have endless tries.
 */
export function endOfAttempt(input: {
  questions: DrawnQuestion[]
  answers: SkillTestAnswers
  needed: number
  handedIn: boolean
  /** Whether another attempt was cut off within the waiting time. */
  excusedBefore: boolean
}): { status: Exclude<SkillTestStatus, 'running'>; correct: number } {
  const { questions, answers, needed } = input
  const correct = countRight(questions, answers)
  if (correct >= needed) return { status: 'passed', correct }
  const open = questions.some((_, index) => !answers[index])
  const cutOff = !input.handedIn && open && !input.excusedBefore
  return { status: cutOff ? 'interrupted' : 'failed', correct }
}

export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 86_400_000)
}

/** A result is good for one year. */
export function validUntil(passedAt: Date) {
  const end = new Date(passedAt)
  end.setUTCFullYear(end.getUTCFullYear() + 1)
  return end
}

export function wasExcusedRecently(
  attempts: Array<{ status: SkillTestStatus; finishedAt: Date | null }>,
  now: Date
) {
  const since = addDays(now, -SKILL_TEST_WAIT_DAYS)
  return attempts.some(
    ({ status, finishedAt }) => status === 'interrupted' && !!finishedAt && finishedAt > since
  )
}

/**
 * From when a candidate can take the test again, given their attempts at
 * it; null when nothing is in the way. The last one that counted decides.
 */
export function nextStart(
  attempts: Array<{ status: SkillTestStatus; finishedAt: Date | null }>,
  now: Date
): Date | null {
  const last = attempts
    .filter(({ status, finishedAt }) => finishedAt && (status === 'passed' || status === 'failed'))
    .sort((a, b) => b.finishedAt!.getTime() - a.finishedAt!.getTime())[0]
  if (!last) return null
  const from =
    last.status === 'failed'
      ? addDays(last.finishedAt!, SKILL_TEST_WAIT_DAYS)
      : addDays(validUntil(last.finishedAt!), -SKILL_TEST_RENEW_DAYS)
  return from > now ? from : null
}
