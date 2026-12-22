import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import InterviewMessage from '#models/interview_message'
import type Job from '#models/job'
import type User from '#models/user'
import { INVITATION_DAYS } from '#domain/interview'

const guide = {
  introduction:
    'Thank you for applying. We would like to hear about your work in your own words before we talk. There are no trick questions, and spelling does not matter.',
  topics: [
    {
      title: 'An API you built or ran, and how much traffic it had',
      lookFor: 'Real numbers, and what they did when it got slow.',
    },
    {
      title: 'Finding and fixing a slow PostgreSQL query',
      lookFor: 'Reads query plans, knows when an index does not help.',
    },
    {
      title: 'Reviewing code and helping junior colleagues',
      lookFor: 'Explains the reason behind a comment, leaves room for other solutions.',
    },
    {
      title: 'Working with people in other places',
      lookFor: 'Writes things down, does not wait for the next call.',
    },
  ],
  minutes: 30,
  maxQuestions: 10,
}

const conversation: Array<{ topic: number; followUp?: boolean; question: string; answer: string }> =
  [
    {
      topic: 0,
      question:
        'Can you tell me about an API you built or ran? What did it do, and how much traffic did it have?',
      answer:
        'At my last job I looked after the tracking API of a logistics company. Drivers and shops asked it where a parcel was, around 900 requests a second before Christmas and 200 on a normal day. It was Node.js with PostgreSQL behind it. Three of us built it and I was the one on call for it for two years.',
    },
    {
      topic: 1,
      question:
        'You mention PostgreSQL. Can you describe a slow query you found there, and how you fixed it?',
      answer: 'We had a slow one on the parcels table and I added an index.',
    },
    {
      topic: 1,
      followUp: true,
      question: 'How did you find out that an index was what was missing?',
      answer:
        'EXPLAIN ANALYZE showed a sequential scan over 40 million rows for the list of open parcels of one shop. There was an index on shop_id, but half of the parcels belong to three big shops, so the planner ignored it for those. A partial index on shop_id where delivered_at is null brought it from 2 seconds to 15 milliseconds.',
    },
    {
      topic: 2,
      question: 'How do you go about reviewing the code of a colleague who is new to the team?',
      answer:
        'I read it once without writing anything, to see what they are trying to do. Then I mark what has to change and what is only my taste, and I say which is which. For bigger things I call them instead of leaving twenty comments. With Sam, who joined from a bootcamp, I also asked him to review my changes, which helped both of us.',
    },
    {
      topic: 3,
      question:
        'Part of this team works remotely. How have you worked with people in other places?',
      answer:
        'Half of my team was in Lagos and I was in London. We wrote short notes about every decision, because otherwise the others only heard about it the day after. I like a call for the start of something new, and writing for everything after that.',
    },
  ]

/**
 * A guide for one advert, a finished interview to read, and an invitation
 * that candidate@example.com can take up.
 */
export async function seedDemoInterviews(
  job: Job,
  invitedBy: User,
  client: TransactionClientContract
) {
  await InterviewGuide.create({ jobId: job.id, enabled: true, ...guide }, { client })
  const applicationOf = (email: string) =>
    Application.query({ client })
      .where('job_id', job.id)
      .where('candidate_email', email)
      .firstOrFail()

  const invitedAt = DateTime.now().minus({ hours: 20 })
  const waiting = await applicationOf('candidate@example.com')
  await Interview.create(
    {
      applicationId: waiting.id,
      invitedById: invitedBy.id,
      status: 'invited',
      expiresAt: invitedAt.plus({ days: INVITATION_DAYS }),
      createdAt: invitedAt,
    },
    { client }
  )

  const done = await applicationOf('tom.okafor@example.com')
  let at = DateTime.now().minus({ days: 1, hours: 3 })
  const interview = await Interview.create(
    {
      applicationId: done.id,
      invitedById: invitedBy.id,
      status: 'finished',
      endReason: 'complete',
      guide,
      expiresAt: at.plus({ days: 1 }),
      consentedAt: at,
      startedAt: at,
      secondsUsed: conversation.length * 200,
      connectionName: 'Demo',
      model: 'demo-model',
      createdAt: at.minus({ hours: 5 }),
    },
    { client }
  )
  for (const [index, { topic, followUp = false, question, answer }] of conversation.entries()) {
    const turn = { interviewId: interview.id, topic, followUp }
    await InterviewMessage.createMany(
      [
        { ...turn, position: index * 2, role: 'interviewer', body: question, createdAt: at },
        {
          ...turn,
          position: index * 2 + 1,
          role: 'candidate',
          body: answer,
          createdAt: at.plus({ seconds: 200 }),
        },
      ],
      { client }
    )
    at = at.plus({ seconds: 210 })
  }
  interview.finishedAt = at
  await interview.save()
}
