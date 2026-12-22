import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import type Job from '#models/job'
import type User from '#models/user'
import VideoQuestionSet from '#models/video_question_set'
import VideoRequest from '#models/video_request'
import { VIDEO_INVITATION_DAYS } from '#domain/video_answer'

const asked = {
  introduction:
    'Part of this job is explaining technical things to customers, so we would like to hear you do that. Answer on video or in writing, as you like.',
  questions: [
    {
      prompt: 'Explain to somebody who does not program what a database index is.',
      seconds: 90,
    },
    {
      prompt: 'A customer says that our reports are slow. What do you ask them first?',
      seconds: 60,
    },
  ],
}

/** Questions for one advert, which candidate@example.com can answer. */
export async function seedDemoVideoAnswers(
  job: Job,
  askedBy: User,
  client: TransactionClientContract
) {
  await VideoQuestionSet.create({ jobId: job.id, ...asked }, { client })
  const application = await Application.query({ client })
    .where('job_id', job.id)
    .where('candidate_email', 'candidate@example.com')
    .firstOrFail()
  await VideoRequest.create(
    {
      applicationId: application.id,
      invitedById: askedBy.id,
      ...asked,
      expiresAt: DateTime.now().plus({ days: VIDEO_INVITATION_DAYS }),
    },
    { client }
  )
}
