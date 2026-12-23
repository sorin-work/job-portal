import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Interview from '#models/interview'
import InterviewForm from '#models/interview_form'
import InterviewFormCorrection from '#models/interview_form_correction'
import InterviewGuide from '#models/interview_guide'
import InterviewKit from '#models/interview_kit'
import type Job from '#models/job'
import type User from '#models/user'
import { kitFromGuide, type FormContent } from '#domain/interview_kit'

// For the topics of demo_interviews.ts, in its order.
const questions = [
  ['Which part of it did you build yourself?', 'What broke first when there was more traffic?'],
  ['How did you find the query?', 'What did you try that did not help?'],
  ['Tell me about a review that led to a disagreement.'],
  ['How do you hand over work at the end of your day?'],
]

const content: FormContent = {
  answers: [
    {
      level: 'clear',
      note: 'Built the lookup by parcel number himself. Went through the evening when the connection pool ran out, step by step, with what he would check first today.',
    },
    { level: 'mostly', note: 'Reads query plans. Has not worked with partitioned tables so far.' },
    {
      level: 'partly',
      note: 'Says what is taste and what is not. No example of a disagreement came to mind.',
    },
    { level: 'not_asked', note: '' },
  ],
  recommendation: 'rather_yes',
  reason:
    'Solid on the technical side, and honest about what he does not know. I would like somebody to ask about working with juniors.',
}

/**
 * A kit with the topics of the written interview, and a form about the person
 * who took it. The owner has not written theirs, so for them it is hidden.
 */
export async function seedInterviewKit(
  job: Job,
  colleague: User,
  client: TransactionClientContract
) {
  const guide = await InterviewGuide.query({ client }).where('job_id', job.id).firstOrFail()
  const topics = kitFromGuide(guide.topics).map((topic, index) => ({
    ...topic,
    questions: questions[index] ?? [],
  }))
  await InterviewKit.create({ jobId: job.id, topics }, { client })

  const interview = await Interview.query({ client })
    .where('status', 'finished')
    .whereHas('application', (q) => q.where('job_id', job.id))
    .firstOrFail()
  const sentAt = interview.finishedAt!.plus({ hours: 20 })
  const form = await InterviewForm.create(
    {
      applicationId: interview.applicationId!,
      authorId: colleague.id,
      topics,
      content,
      version: 1,
      sentAt,
      createdAt: sentAt.minus({ hours: 1 }),
    },
    { client }
  )
  await InterviewFormCorrection.create(
    {
      formId: form.id,
      topic: 2,
      value: 'mostly',
      reason:
        'He sent the example of a disagreement by email in the evening, and it is a good one.',
      createdAt: sentAt.plus({ hours: 3 }),
    },
    { client }
  )
}
