import type Application from '#models/application'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import { generalForCandidate } from '#presenters/general_interview_presenter'
import { currentGuide, subjectOf } from '#services/interview_subject'
import { TERMS_WITH_SIGNALS, type InterviewGuideCopy } from '#domain/interview'
import type { AnswerSignals } from '#domain/interview_signals'
import { isActive } from '#domain/pipeline'
import { recordingsForCandidate, voiceForCandidate } from '#presenters/recording_presenter'
import { llmBlock } from '#services/llm/index'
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
import { signalsOf } from '#services/interview_signals'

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
  const signals = await signalsOf(interview)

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
      client: application?.job.client ?? null,
      path: application?.job.path ?? '/profile/interviews',
    },
    introduction: guide?.introduction ?? null,
    topics: guide?.topics.map((topic) => topic.title) ?? [],
    minutes: guide?.minutes ?? 0,
    maxQuestions: guide?.maxQuestions ?? 0,
    question: question
      ? { position: question.position, number: exchanges.length, body: question.body }
      : null,
    // A general interview is typed, see recording_service.ts.
    voice:
      question && !interview.field ? await voiceForCandidate(interview, question.position) : null,
    recordings: await recordingsForCandidate(interview),
    paused,
    waiting: isWaiting(interview),
    secondsLeft: Math.max(0, Math.round(secondsLeftOf(interview))),
    answered: exchanges
      .filter((exchange) => exchange.answer !== null)
      .map(({ question: asked, answer }, index) => ({
        question: asked,
        answer: answer!,
        // The same as the team sees.
        ...withSignals(signals[index]),
      })),
    records: interview.termsVersion >= TERMS_WITH_SIGNALS,
  }
}

/** Left out where nothing was recorded. */
function withSignals(signals: AnswerSignals | null | undefined) {
  return signals ? { signals } : {}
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
  await application.loadOnce('job')
  const modelBlock = await llmBlock('interview', { companyId: application.job.companyId })
  const available = modelBlock !== 'unavailable'
  const offer = {
    available,
    paused: modelBlock === 'budget',
    enabled: guide?.enabled ?? false,
    canInvite: available && active && !!guide?.enabled && (!interview || mayInviteAgain(interview)),
  }
  if (!interview) return { offer, interview: null }

  const over = !active || interview.status === 'finished' || interview.status === 'person'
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
      answers: exchangesOf(interview).filter((exchange) => exchange.answer !== null).length,
      records: interview.termsVersion >= TERMS_WITH_SIGNALS,
      topics: over ? await transcriptByTopic(interview) : null,
    },
  }
}

/** Questions and answers under the topic they belong to, for a team. The same for both kinds. */
export async function transcriptByTopic(interview: Interview) {
  const exchanges = exchangesOf(interview)
  const answers = exchanges.filter((exchange) => exchange.answer !== null)
  const signals = await signalsOf(interview)
  return (interview.guide?.topics ?? []).map((topic, index) => ({
    title: topic.title,
    lookFor: topic.lookFor,
    exchanges: exchanges
      .filter((exchange) => exchange.topic === index)
      .map((exchange) => ({
        question: exchange.question,
        answer: exchange.answer,
        followUp: exchange.followUp,
        ...withSignals(signals[answers.indexOf(exchange)]),
      })),
  }))
}
