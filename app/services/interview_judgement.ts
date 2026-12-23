import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Application from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import Interview from '#models/interview'
import InterviewScorecard from '#models/interview_scorecard'
import LookAgainRequest from '#models/look_again_request'
import { askUntil } from '#domain/look_again'
import { isActive } from '#domain/pipeline'
import { scoreThatCounts } from '#domain/scorecard'

/**
 * What can be read about how an interview was judged, for the candidate, the
 * emails and app/services/look_again_service.ts, which changes it.
 */

type Trx = TransactionClientContract

export type Judgement = {
  application: Application
  interview: Interview
  /** Null while there is nothing to read, although they have asked before. */
  card: InterviewScorecard | null
  request: LookAgainRequest | null
}

/**
 * What the candidate may know, or null. For an open application only a
 * scorecard that was shown is looked for, so one that is not shown takes the
 * same way through here as none at all, and nothing can be told from the
 * answer or from how long it takes. Whoever calls this has checked that the
 * application is theirs, and has loaded its advert.
 */
export async function judgementOf(
  application: Application,
  interview: Interview,
  trx?: Trx
): Promise<Judgement | null> {
  const client = trx ? { client: trx } : undefined
  const open = isActive(application.status)
  const card = await InterviewScorecard.query(client)
    .where('interview_id', interview.id)
    .whereNotNull('topics')
    .if(open, (q) => q.whereNotNull('released_at'))
    .preload('corrections', (q) => q.where('company_id', application.job.companyId))
    .first()
  const request = await LookAgainRequest.query(client).where('interview_id', interview.id).first()
  // The team does not see a card either while the interview goes on.
  const readable = interview.status === 'finished' ? card : null
  return readable || request ? { application, interview, card: readable, request } : null
}

/** For the candidate's page of an application. */
export async function judgementForApplication(application: Application) {
  const interview = await Interview.findBy('applicationId', application.id)
  return interview && judgementOf(application, interview)
}

/** An interview of this candidate that they may read about, or null. */
export async function findJudgement(userId: number, interviewId: unknown) {
  const interview = await Interview.query()
    .where('id', Number(interviewId) || 0)
    .whereHas('application', (q) => q.where('candidate_id', userId))
    .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
    .first()
  return interview && judgementOf(interview.application, interview)
}

/** The request about an application's interview. Whoever calls this has checked the company. */
export async function requestAbout(applicationId: number) {
  return LookAgainRequest.query()
    .whereHas('interview', (q) => q.where('application_id', applicationId))
    .preload('answeredBy')
    .first()
}

/** The move that ended the application, or null while it is open. */
export async function endOf(application: Application, trx?: Trx) {
  if (isActive(application.status)) return null
  return ApplicationStatusChange.query(trx ? { client: trx } : undefined)
    .where('application_id', application.id)
    .where('to_status', application.status)
    .orderBy('id', 'desc')
    .first()
}

/** The last moment to ask, or null when it is not possible at all. */
export async function lastDayToAsk({ application, card }: Judgement, trx?: Trx) {
  if (!card) return null
  const ended = await endOf(application, trx)
  return askUntil({
    status: application.status,
    releasedAt: card.releasedAt?.toJSDate() ?? null,
    endedAt: (ended?.createdAt ?? application.updatedAt)?.toJSDate() ?? null,
  })
}

/** What counts for each topic, a person's score before the model's. */
export function scoresOf(card: InterviewScorecard) {
  return card.topics!.map((topic, index) =>
    scoreThatCounts(topic, card.corrections.find((row) => row.topic === index) ?? null)
  )
}
