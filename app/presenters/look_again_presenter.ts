import type Application from '#models/application'
import type InterviewScorecard from '#models/interview_scorecard'
import type LookAgainRequest from '#models/look_again_request'
import User from '#models/user'
import { isShown, judgedTopic, lookAgainState } from '#domain/look_again'
import { isActive } from '#domain/pipeline'
import {
  endOf,
  judgementForApplication,
  lastDayToAsk,
  requestAbout,
  type Judgement,
} from '#services/interview_judgement'
import { findScorecard, isAskedFor, isCurrent, isRunning } from '#services/scorecard_service'

const stateOf = (request: LookAgainRequest, application: Application) =>
  lookAgainState(
    {
      status: application.status,
      dueAt: request.dueAt.toJSDate(),
      answeredAt: request.answeredAt?.toJSDate() ?? null,
    },
    new Date()
  )

/**
 * A line for the candidate's page of an application. Null while they may not
 * know anything, whether there is something or not.
 */
export async function judgementLinkForCandidate(application: Application) {
  const judgement = await judgementForApplication(application)
  if (!judgement) return null
  const { interview, request } = judgement
  return {
    interviewId: interview.id,
    asked: request && stateOf(request, application),
    askUntil: request ? null : await stillPossible(judgement),
  }
}

async function stillPossible(judgement: Judgement) {
  const until = await lastDayToAsk(judgement)
  return until && until > new Date() ? until.toISOString() : null
}

/**
 * The candidate's page. Everything they get is picked by hand here: what is
 * not in it (numbers, names, reasons of the model, what the team wrote for
 * itself, which model it was) must not be in the props either.
 */
export async function judgementForCandidate(judgement: Judgement) {
  const { application, interview, card, request } = judgement
  const { job } = application
  return {
    interviewId: interview.id,
    application: {
      id: application.id,
      open: isActive(application.status),
      withdrawn: application.status === 'withdrawn',
    },
    job: {
      title: job.title,
      company: job.company.name,
      client: job.client,
      website: job.company.website,
    },
    /** Made before they went on with the interview. */
    outdated: card !== null && !isCurrent(card, interview),
    topics: card
      ? card.topics!.map((topic, index) =>
          judgedTopic(topic, card.corrections.find((row) => row.topic === index) ?? null)
        )
      : null,
    askUntil: request ? null : await stillPossible(judgement),
    request: request && {
      state: stateOf(request, application),
      reason: request.reason,
      askedAt: request.askedAt.toISO()!,
      dueAt: request.dueAt.toISO()!,
      answer: request.answeredAt && {
        text: request.answer!,
        changed: request.changed!,
        at: request.answeredAt.toISO()!,
        byJudge: request.answeredByJudge!,
      },
    },
  }
}

/** Next to the scorecard on the team's page. Null when there is nothing to show or to answer. */
export async function lookAgainForEmployer(application: Application, userId: number) {
  const found = await findScorecard(application.id)
  const request = await requestAbout(application.id)
  const card = found?.interview.status === 'finished' && found.card?.topics ? found.card : null
  if (!card && !request) return null
  return {
    shown: card && (await shownSince(application, card)),
    canRelease:
      card !== null &&
      application.candidateId !== null &&
      !isShown({ status: application.status, released: card.releasedAt !== null }) &&
      isCurrent(card, found!.interview) &&
      !isRunning(card) &&
      !(await isAskedFor(found!.interview)),
    request: request && (await requestForEmployer(request, application, userId)),
  }
}

/** Since when the candidate can read it, and why. */
async function shownSince(application: Application, card: InterviewScorecard) {
  if (card.releasedAt) {
    const by = card.releasedBy?.fullName ?? null
    return { because: 'released' as const, at: card.releasedAt.toISO()!, by }
  }
  if (isActive(application.status)) return null
  const end = await endOf(application)
  const at = end?.createdAt ?? application.updatedAt
  return { because: 'over' as const, at: at?.toISO() ?? null, by: null }
}

async function requestForEmployer(
  request: LookAgainRequest,
  application: Application,
  userId: number
) {
  const judges = request.judgedBy.length ? await User.query().whereIn('id', request.judgedBy) : []
  return {
    state: stateOf(request, application),
    reason: request.reason,
    askedAt: request.askedAt.toISO()!,
    dueAt: request.dueAt.toISO()!,
    judges: judges.filter((judge) => judge.id !== userId).map((judge) => judge.fullName),
    youJudged: request.judgedBy.includes(userId),
    answer: request.answeredAt && {
      text: request.answer!,
      changed: request.changed!,
      at: request.answeredAt.toISO()!,
      by: request.answeredBy?.fullName ?? 'Former member',
      byJudge: request.answeredByJudge!,
    },
  }
}
