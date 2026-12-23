import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import AdvertQuestion from '#models/advert_question'
import type Job from '#models/job'
import PublishedAnswer from '#models/published_answer'
import User from '#models/user'

/** A question that was answered for everybody, and one that waits for the team. */
export async function seedDemoQuestions(job: Job, by: User, client: TransactionClientContract) {
  const asker = await User.findByOrFail('email', 'candidate@example.com', { client })
  const askedAt = DateTime.now().minus({ hours: 30 })
  const answeredAt = askedAt.plus({ hours: 4 })
  const answer =
    'Two, Tuesday and Thursday. Everybody chooses the others, and nobody counts them in school holidays.'
  const published = await PublishedAnswer.create(
    {
      jobId: job.id,
      question: 'How many days a week are you in the office?',
      answer,
      createdAt: answeredAt,
    },
    { client }
  )
  await AdvertQuestion.createMany(
    [
      {
        jobId: job.id,
        askerId: asker.id,
        question: 'I bring my children to school. How many days do I have to be in Rotterdam?',
        askedAt,
        answer,
        answeredAt,
        answeredById: by.id,
        publishedAnswerId: published.id,
      },
      {
        jobId: job.id,
        askerId: asker.id,
        question: 'Is there an on-call rota, and how often is it my turn?',
        askedAt: askedAt.plus({ hours: 25 }),
      },
    ],
    { client }
  )
}
