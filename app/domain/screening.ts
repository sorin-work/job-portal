export type QuestionSpec = {
  id: number
  prompt: string
  kind: 'text' | 'yes_no'
  required: boolean
}

export const ANSWER_MAX_LENGTH = 2000

/**
 * Checks the answers sent with an application against the advert's
 * questions. The form sends them as answers[q<id>]: with plain numbers as
 * keys, the query string parser turns them into an array and drops the gaps. Answers to unknown questions are ignored; a yes/no question
 * takes "yes" or "no" only. Returns the answers to store and the errors,
 * keyed like the form fields ("answers.12").
 */
export function checkAnswers(questions: QuestionSpec[], raw: unknown) {
  const given = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const answers: Array<{ questionId: number; answer: string }> = []
  const errors: Record<string, string> = {}

  for (const question of questions) {
    const key = `answers.${question.id}`
    const value = given[`q${question.id}`]
    const text = typeof value === 'string' ? value.trim() : ''

    if (!text) {
      if (question.required) errors[key] = 'Please answer this question.'
      continue
    }
    if (question.kind === 'yes_no' && text !== 'yes' && text !== 'no') {
      errors[key] = 'Choose yes or no.'
      continue
    }
    if (text.length > ANSWER_MAX_LENGTH) {
      errors[key] = `Keep the answer under ${ANSWER_MAX_LENGTH} characters.`
      continue
    }
    answers.push({ questionId: question.id, answer: text })
  }

  return { answers, errors }
}
