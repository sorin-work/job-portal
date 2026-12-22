import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Interview from '#models/interview'
import { counts, isFree, type GeneralField } from '#domain/general_interview'

/**
 * What the start and the end of a general interview mean for the other
 * attempts. Called by app/services/interview_service.ts, inside the
 * transaction that changes the interview.
 *
 * The candidate's row is locked before any of their general interviews, as
 * for every other change of a candidate's data. So an attempt that ends, a
 * deletion and somebody attaching it take turns.
 */

/** Locks the owner of a general interview; nothing for any other interview. */
export async function lockCandidateOf(interviewId: number, trx: TransactionClientContract) {
  await trx
    .from('users')
    .where('id', trx.from('interviews').where('id', interviewId).select('candidate_id'))
    .forUpdate()
    .select('id')
}

export async function noteStart(interview: Interview, trx: TransactionClientContract) {
  if (!interview.field) return
  await trx.rawQuery(
    `INSERT INTO general_interview_attempts (user_id, field, last_started_at) VALUES (?, ?, ?)
     ON CONFLICT (user_id, field) DO UPDATE SET last_started_at = excluded.last_started_at`,
    [interview.candidateId!, interview.field, interview.startedAt!.toJSDate()]
  )
}

/** The month does not count for an attempt that the app is to blame for. */
export async function forgetStart(
  userId: number,
  field: GeneralField,
  trx: TransactionClientContract
) {
  await trx
    .from('general_interview_attempts')
    .where('user_id', userId)
    .where('field', field)
    .delete()
}

/**
 * An attempt is over. When it counts, everything from before it is deleted,
 * with its scores and what companies corrected about them: nobody has a use
 * for it any more, and what is not there cannot be shown by mistake.
 */
export async function settleAttempt(interview: Interview, trx: TransactionClientContract) {
  const { id, field, candidateId, endReason, status, messages } = interview
  if (!field || !candidateId) return
  const said = (role: string) => messages.filter((message) => message.role === role).length
  if (isFree({ endReason, questions: said('interviewer') })) {
    await forgetStart(candidateId, field, trx)
  }
  if (!counts({ status, endReason, answers: said('candidate') })) return
  await Interview.query({ client: trx })
    .where('candidate_id', candidateId)
    .where('field', field)
    .whereNot('id', id)
    .delete()
}
