import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import CaseAttempt from '#models/case_attempt'
import CaseDocument from '#models/case_document'
import CaseLevel from '#models/case_level'
import CaseSuggestion from '#models/case_suggestion'
import type Job from '#models/job'
import type User from '#models/user'
import WrittenCase from '#models/written_case'
import type { TopicScore } from '#domain/scorecard'
import { CASE_INSTRUCTIONS, INVITATION_DAYS } from '#domain/written_case'

const design = {
  title: 'Drivers miss the "not at home" button',
  text: `Drivers scan a parcel and then tap what happened to it. When nobody is at home they should tap **Not at home**, but one in five taps **Delivered** and calls us later.

1. What do you think goes wrong, and what would you look at to find out?
2. Describe a change to the screen. Words are enough, nobody has to draw.
3. How would you know after two weeks whether it helped?`,
  minutes: 45,
  points: [
    {
      title: 'Asks why before changing something',
      lookFor: 'Names more than one possible cause and how to tell them apart.',
    },
    {
      title: 'Thinks of the person at the door',
      lookFor: 'Gloves, rain, one hand, in a hurry.',
    },
    { title: 'Says how to measure it', lookFor: 'A number from before and after.' },
  ],
}

const drivers = `Notes from three days in the van

- All of them hold the phone in the left hand and the parcel in the right.
- "Delivered" is where the thumb is. "Not at home" is at the top right.
- Two drivers said that they tap first and ring afterwards, because the app is slow to open.
- With gloves the first tap often does nothing, and the second one hits what is below.`

const clinic = {
  title: 'Patients give up in the booking form',
  text: `Half of the patients who open our booking form on a phone do not finish it. The practice sees them again on the telephone.

1. Read the messages. What are the two or three things you would change first?
2. Explain **one** of them to a colleague who builds it with you: what it does, and what must work with a screen reader.
3. What would you leave out for now, and why?`,
  minutes: 40,
  points: [
    { title: 'Chooses, and says why', lookFor: 'Two or three things instead of all of them.' },
    {
      title: 'Explains so that somebody else can build it',
      lookFor: 'What happens on an error, and what is read aloud.',
    },
  ],
}

const messages = `Messages from the front desk, last week

- "It said that my date of birth is wrong. I do not know what it wants."
- "I had to start again when I went back to look for my insurance number."
- "My father uses the voice on his phone. It only said button, button, button."
- "The free times were gone when I had filled in everything."`

const answer = `I would first separate two cases: drivers who tap the wrong button, and drivers who tap before they know. Your notes say that some tap first and ring afterwards, so a bigger button alone would not help them.

To find out I would look at the time between the scan and the tap. If "Delivered" is tapped within three seconds, nobody can have opened a door.

The change: after the scan the screen shows two large buttons of the same size, one above the other, both in reach of the left thumb. "Delivered" asks for the name or a photo, "Not at home" does not, so the quick way is no longer the wrong one. The buttons have to work with gloves and one hand.

After two weeks I would compare the calls to the office about wrong parcels, which you say is one in five now, with the same two weeks before.`

const suggested: TopicScore[] = [
  {
    title: design.points[0].title,
    score: 5,
    gap: null,
    reason: 'Two causes are kept apart, with a way to tell which one it is.',
    quotes: [
      'drivers who tap the wrong button, and drivers who tap before they know',
      'If "Delivered" is tapped within three seconds, nobody can have opened a door.',
    ],
  },
  {
    title: design.points[1].title,
    score: 4,
    gap: null,
    reason: 'One hand and gloves are part of the design. The hurry is only touched on.',
    quotes: ['The buttons have to work with gloves and one hand.'],
  },
  { title: design.points[2].title, score: null, gap: 'no_evidence', reason: null, quotes: [] },
]

/**
 * A case that was handed in, read by a model and by a person, and one that
 * candidate@example.com can start.
 */
export async function seedDemoCases(
  jobs: { design: Job; frontend: Job },
  by: User,
  client: TransactionClientContract
) {
  const applicationOf = (job: Job, email: string) =>
    Application.query({ client })
      .where('job_id', job.id)
      .where('candidate_email', email)
      .firstOrFail()
  const caseOf = async (job: Job, task: typeof design, title: string, body: string) => {
    const values = { jobId: job.id, enabled: true, suggestsScores: true, ...task }
    const { id: caseId } = await WrittenCase.create(values, { client })
    return CaseDocument.create({ caseId, title, kind: 'text', body }, { client })
  }

  await caseOf(jobs.frontend, clinic, 'Messages from the front desk', messages)
  const sentAt = DateTime.now().minus({ hours: 6 })
  const waiting = await applicationOf(jobs.frontend, 'candidate@example.com')
  await CaseAttempt.create(
    {
      applicationId: waiting.id,
      status: 'invited',
      expiresAt: sentAt.plus({ days: INVITATION_DAYS }),
      createdAt: sentAt,
    },
    { client }
  )

  const { id, title, kind } = await caseOf(jobs.design, design, 'Notes from the van', drivers)
  const done = await applicationOf(jobs.design, 'lena.vogel@example.com')
  const startedAt = DateTime.now().minus({ days: 1, hours: 3 })
  const finishedAt = startedAt.plus({ minutes: 38 })
  const attempt = await CaseAttempt.create(
    {
      applicationId: done.id,
      invitedById: by.id,
      status: 'finished',
      endReason: 'handed_in',
      task: { ...design, documents: [{ id, title, kind }] },
      expiresAt: startedAt.plus({ days: 1 }),
      consentedAt: startedAt,
      toldOfModel: true,
      startedAt,
      finishedAt,
      secondsUsed: 38 * 60,
      answer,
      answerSavedAt: finishedAt,
      createdAt: startedAt.minus({ hours: 20 }),
    },
    { client }
  )
  await CaseSuggestion.create(
    {
      attemptId: attempt.id,
      points: suggested,
      aboutFinishedAt: finishedAt,
      suggestedAt: finishedAt.plus({ minutes: 4 }),
      connectionName: 'Demo',
      model: 'demo-model',
      instructions: CASE_INSTRUCTIONS,
      round: 1,
      triesFor: finishedAt,
    },
    { client }
  )
  await CaseLevel.create(
    {
      attemptId: attempt.id,
      point: 2,
      level: 3,
      reason: 'The number is there. That fewer parcels in summer change it too is not.',
      givenById: by.id,
      givenAt: finishedAt.plus({ hours: 2 }),
    },
    { client }
  )
}
