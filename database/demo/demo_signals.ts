import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Interview from '#models/interview'
import InterviewAnswerSignal from '#models/interview_answer_signal'
import type Job from '#models/job'
import { TERMS_WITH_SIGNALS } from '#domain/interview'

/** In the order of the answers in demo_interviews.ts: ordinary ones, one of them drafted elsewhere. */
const signals = [
  { firstTextSeconds: 35, pastedCharacters: 0, timesAway: 1 },
  { firstTextSeconds: 12, pastedCharacters: 0, timesAway: 0 },
  { firstTextSeconds: 150, pastedCharacters: 280, timesAway: 3 },
  { firstTextSeconds: 48, pastedCharacters: 0, timesAway: 0 },
  // A browser that sent nothing.
  { firstTextSeconds: null, pastedCharacters: null, timesAway: null },
]

/** How the answers of the finished demo interview were written. */
export async function seedDemoSignals(job: Job, client: TransactionClientContract) {
  const interview = await Interview.query({ client })
    .where('status', 'finished')
    .whereHas('application', (q) => q.where('job_id', job.id))
    .preload('messages')
    .firstOrFail()
  await interview.merge({ termsVersion: TERMS_WITH_SIGNALS }).save()

  const answers = interview.messages.filter((message) => message.role === 'candidate')
  await InterviewAnswerSignal.createMany(
    answers.map((answer, index) => ({ messageId: answer.id, openSeconds: 200, ...signals[index] })),
    { client }
  )
}
