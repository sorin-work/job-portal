import logger from '@adonisjs/core/services/logger'
import type Interview from '#models/interview'
import InterviewAnswerSignal from '#models/interview_answer_signal'
import { TERMS_WITH_SIGNALS } from '#domain/interview'
import { believable, type AnswerSignals } from '#domain/interview_signals'

/** What the server knows about an answer it has just stored. */
export type AnswerFacts = {
  id: number
  length: number
  openSeconds: number | null
  termsVersion: number
}

/**
 * Notes how an answer was written, if the candidate was told so. Call it when
 * the answer is safe and no transaction is open: whatever goes wrong here is
 * logged, and the answer stands without it.
 */
export async function recordSignals(answer: AnswerFacts, sent: unknown): Promise<void> {
  if (answer.termsVersion < TERMS_WITH_SIGNALS) return
  try {
    await InterviewAnswerSignal.create({ messageId: answer.id, ...believable(sent, answer) })
  } catch (error) {
    logger.warn({ err: error, message: answer.id }, 'could not note how an answer was written')
  }
}

/**
 * For the pages of the candidate and the team, one entry per answer in the
 * order they were given. Not for prompts, scores, lists or filters.
 */
export async function signalsOf(interview: Interview): Promise<Array<AnswerSignals | null>> {
  const answers = interview.messages.filter((message) => message.role === 'candidate')
  if (answers.length === 0 || interview.termsVersion < TERMS_WITH_SIGNALS) return []
  const rows = await InterviewAnswerSignal.query().whereIn(
    'message_id',
    answers.map((answer) => answer.id)
  )
  const byAnswer = new Map(rows.map((row) => [row.messageId, row]))
  return answers.map((answer) => {
    const row = byAnswer.get(answer.id)
    if (!row) return null
    const { openSeconds, firstTextSeconds, pastedCharacters, timesAway } = row
    return { openSeconds, firstTextSeconds, pastedCharacters, timesAway }
  })
}
