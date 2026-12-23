import type Application from '#models/application'
import Interview from '#models/interview'
import type { PersonAnswer } from '#domain/adjustments'
import { isActive } from '#domain/pipeline'
import { stateOf, talksOf } from '#services/talk_facts'

/** How a request stands, for both sides. */
export type PersonState = {
  /** `talk` when times were offered, whatever became of them. */
  answer: PersonAnswer | 'talk' | null
  talkId: number | null
}

/**
 * Times that were offered since then, or a talk that was under way already,
 * are an answer. One that the company called off is none.
 */
export async function personStateOf(interview: Interview): Promise<PersonState> {
  const { applicationId, personRequestedAt, personAnswer } = interview
  if (applicationId && personRequestedAt) {
    const talks = await talksOf(applicationId)
    const talk = talks.find((one) => {
      const state = stateOf(one)
      if (state === 'open' || state === 'booked') return true
      return one.createdAt >= personRequestedAt && one.cancelledBy !== 'team'
    })
    if (talk) return { answer: 'talk', talkId: talk.id }
  }
  return { answer: personAnswer, talkId: null }
}

/** Whether this applicant asked for a person and nobody has answered yet. */
export async function waitsForPerson(application: Application): Promise<boolean> {
  if (!isActive(application.status)) return false
  const interview = await Interview.query()
    .where('application_id', application.id)
    .where('status', 'person')
    .first()
  if (!interview) return false
  const { answer } = await personStateOf(interview)
  return answer === null
}
