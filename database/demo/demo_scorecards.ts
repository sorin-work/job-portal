import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Interview from '#models/interview'
import InterviewScorecard from '#models/interview_scorecard'
import InterviewScoreCorrection from '#models/interview_score_correction'
import type Job from '#models/job'
import type User from '#models/user'
import { INTERVIEW_TERMS } from '#domain/interview'
import type { TopicScore } from '#domain/scorecard'

// The topics of demo_interviews.ts, in its order.
const topics: TopicScore[] = [
  {
    title: 'An API you built or ran, and how much traffic it had',
    score: 4,
    gap: null,
    reason:
      'The candidate names the numbers and was responsible for running the service. What they did when it got slow is not part of this answer.',
    quotes: [
      'around 900 requests a second before Christmas and 200 on a normal day',
      'Three of us built it and I was the one on call for it for two years.',
    ],
  },
  {
    title: 'Finding and fixing a slow PostgreSQL query',
    score: 5,
    gap: null,
    reason:
      'The candidate read the query plan, explains why the existing index was not used and gives the times before and after. Nothing of what was asked for is missing.',
    quotes: [
      'There was an index on shop_id, but half of the parcels belong to three big shops, so the planner ignored it for those.',
      'A partial index on shop_id where delivered_at is null brought it from 2 seconds to 15 milliseconds.',
    ],
  },
  {
    title: 'Reviewing code and helping junior colleagues',
    score: 3,
    gap: null,
    reason:
      'The candidate separates what has to change from what is taste. How they explain the reason behind a comment stays open.',
    quotes: ['I mark what has to change and what is only my taste, and I say which is which'],
  },
  {
    title: 'Working with people in other places',
    score: null,
    gap: 'no_evidence',
    reason: null,
    quotes: [],
  },
]

/** The finished demo interview, scored by a model and corrected by a colleague. */
export async function seedDemoScorecard(
  job: Job,
  correctedBy: User,
  client: TransactionClientContract
) {
  const interview = await Interview.query({ client })
    .where('status', 'finished')
    .whereHas('application', (q) => q.where('job_id', job.id))
    .firstOrFail()
  interview.termsVersion = INTERVIEW_TERMS
  await interview.save()

  const scoredAt = interview.finishedAt!.plus({ minutes: 9 })
  const card = await InterviewScorecard.create(
    {
      interviewId: interview.id,
      topics,
      interviewFinishedAt: interview.finishedAt,
      scoredAt,
      connectionName: interview.connectionName,
      model: interview.model,
      tries: 0,
    },
    { client }
  )
  await InterviewScoreCorrection.create(
    {
      scorecardId: card.id,
      companyId: job.companyId,
      topic: 2,
      score: 4,
      reason:
        'Asking Sam to review his changes too is exactly what we look for. The model missed that.',
      correctedById: correctedBy.id,
      correctedAt: scoredAt.plus({ hours: 2 }),
    },
    { client }
  )
}
