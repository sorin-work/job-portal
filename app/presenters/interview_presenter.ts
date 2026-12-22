import type Application from '#models/application'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import { generalForCandidate } from '#presenters/general_interview_presenter'
import { currentGuide, subjectOf } from '#services/interview_subject'
import type { InterviewGuideCopy } from '#domain/interview'
import { isActive } from '#domain/pipeline'
import { llmAvailable } from '#services/llm/index'
import {
  blockOf,
  exchangesOf,
  findForApplication,
  isPaused,
  isWaiting,
  mayInviteAgain,
  openQuestion,
  secondsLeftOf,
} from '#services/interview_service'

/**
 * What the candidate's page gets. Of the topics only the titles: what a good
 * answer shows is for the team. The clock is a number of seconds, so a wrong
 * clock on the candidate's computer does not matter.
 */
export async function interviewForCandidate(interview: Interview) {
  // A general interview has none, and `general` instead.
  const application = interview.application as Application | null
  const current = interview.guide ? null : await currentGuide(interview)
  const guide: InterviewGuideCopy | null = interview.guide ?? current?.copy ?? null
  const running = interview.status === 'invited' || interview.status === 'active'
  const block = running ? await blockOf(interview) : null
  const paused = isPaused(interview)
  const question = block || paused ? null : openQuestion(interview)
  const exchanges = exchangesOf(interview)

  return {
    id: interview.id,
    applicationId: application?.id ?? null,
    general: await generalForCandidate(interview),
    status: interview.status,
    endReason: interview.endReason,
    block,
    expired:
      interview.status === 'invited' && application && interview.expiresAt.toJSDate() <= new Date(),
    expiresAt: interview.expiresAt.toISO(),
    job: {
      title: application?.job.title ?? subjectOf(interview).job.title,
      company: application?.job.company.name ?? '',
      path: application?.job.path ?? '/profile/interviews',
    },
    introduction: guide?.introduction ?? null,
    topics: guide?.topics.map((topic) => topic.title) ?? [],
    minutes: guide?.minutes ?? 0,
    maxQuestions: guide?.maxQuestions ?? 0,
    question: question
      ? { position: question.position, number: exchanges.length, body: question.body }
      : null,
    paused,
    waiting: isWaiting(interview),
    secondsLeft: Math.max(0, Math.round(secondsLeftOf(interview))),
    answered: exchanges
      .filter((exchange) => exchange.answer !== null)
      .map(({ question: asked, answer }) => ({ question: asked, answer: answer! })),
  }
}

/** Which of these applications have an interview waiting for the candidate. */
export async function waitingInterviews(applicationIds: number[]) {
  if (applicationIds.length === 0) return new Map<number, number>()
  const rows = await Interview.query()
    .whereIn('application_id', applicationIds)
    .whereIn('status', ['invited', 'active'])
    .where('expires_at', '>', new Date())
  return new Map(rows.map((row) => [row.applicationId!, row.id]))
}

/** A line about the interview for the candidate's application page. */
export async function interviewLinkForCandidate(application: Application) {
  const interview = await findForApplication(application.id)
  if (!interview) return null
  return {
    id: interview.id,
    status: interview.status,
    expired: interview.status === 'invited' && mayInviteAgain(interview),
    expiresAt: interview.expiresAt.toISO(),
  }
}

/**
 * What the team sees on the application. The transcript comes when the
 * interview is over, so that nobody reads along while somebody types.
 */
export async function interviewForEmployer(application: Application) {
  const interview = await findForApplication(application.id)
  const active = isActive(application.status) && application.candidateId !== null
  const guide = await InterviewGuide.findBy('jobId', application.jobId)
  const available = await llmAvailable('interview')
  const offer = {
    available,
    enabled: guide?.enabled ?? false,
    canInvite: available && active && !!guide?.enabled && (!interview || mayInviteAgain(interview)),
  }
  if (!interview) return { offer, interview: null }

  const over = !active || interview.status === 'finished' || interview.status === 'person'
  const exchanges = exchangesOf(interview)
  return {
    offer,
    interview: {
      status: interview.status,
      endReason: interview.endReason,
      expired: interview.status === 'invited' && mayInviteAgain(interview),
      invitedAt: interview.createdAt.toISO(),
      invitedByItself: interview.invitedById === null,
      expiresAt: interview.expiresAt.toISO(),
      startedAt: interview.startedAt?.toISO() ?? null,
      finishedAt: interview.finishedAt?.toISO() ?? null,
      personRequestedAt: interview.personRequestedAt?.toISO() ?? null,
      minutesUsed: Math.ceil(interview.secondsUsed / 60),
      minutes: interview.guide?.minutes ?? null,
      model: interview.model,
      answers: exchanges.filter((exchange) => exchange.answer !== null).length,
      topics: over ? await transcriptByTopic(interview) : null,
    },
  }
}

/** Questions and answers under the topic they belong to, for a team. The same for both kinds. */
export async function transcriptByTopic(interview: Interview) {
  const exchanges = exchangesOf(interview)
  return (interview.guide?.topics ?? []).map((topic, index) => ({
    title: topic.title,
    lookFor: topic.lookFor,
    exchanges: exchanges
      .filter((exchange) => exchange.topic === index)
      .map(({ question, answer, followUp }) => ({ question, answer, followUp })),
  }))
}
