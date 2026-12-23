import type { DateTime } from 'luxon'
import type Application from '#models/application'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import { generalForCandidate } from '#presenters/general_interview_presenter'
import { currentGuide, subjectOf } from '#services/interview_subject'
import { TERMS_WITH_SIGNALS, type InterviewGuideCopy } from '#domain/interview'
import { forTeam, type AnswerSignals, type TeamSignals } from '#domain/interview_signals'
import { isActive } from '#domain/pipeline'
import { standingChoice } from '#services/adjustments'
import { canTakeBack } from '#services/person_requests'
import { personStateOf } from '#services/person_state'
import { recordingsForCandidate, voiceForCandidate } from '#presenters/recording_presenter'
import { llmBlock } from '#services/llm/index'
import {
  blockOf,
  exchangesOf,
  findForApplication,
  hasNewClock,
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
  const person = interview.personRequestedAt ? await personStateOf(interview) : null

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
      ai:
        application && !application.job.company.suspendedAt
          ? `/companies/${application.job.company.slug}/ai`
          : null,
    },
    introduction: guide?.introduction ?? null,
    topics: guide?.topics.map((topic) => topic.title) ?? [],
    /** The usual limit. What they have themselves is in secondsLeft. */
    minutes: guide?.minutes ?? 0,
    /** Set where there is a start, and with it a choice. */
    timeChoice:
      interview.status === 'invited' || hasNewClock(interview)
        ? await standingChoice(interview.candidateId ?? application!.candidateId!)
        : null,
    person: person && { ...person, canTakeBack: canTakeBack(interview) },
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
        // What the team sees, and the times, which only they see.
        ...withSignals(signals[index]),
      })),
    records: interview.termsVersion >= TERMS_WITH_SIGNALS,
  }
}

/** The day of something, for a company: no more than that, see docs/adjustments.md. */
export function dayOf(moment: DateTime | null): string | null {
  return moment && moment.toUTC().toISODate()
}

/** Left out where nothing was recorded. */
function withSignals<T extends AnswerSignals | TeamSignals>(signals: T | null | undefined) {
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
  const person = interview.status === 'person' ? await personStateOf(interview) : null
  return {
    id: interview.id,
    status: interview.status,
    expired: interview.status === 'invited' && mayInviteAgain(interview),
    expiresAt: interview.expiresAt.toISO(),
    answered: person !== null && person.answer !== null,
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

  const person = interview.status === 'person' ? await personStateOf(interview) : null
  const over = !active || interview.status === 'finished' || interview.status === 'person'
  return {
    offer,
    interview: {
      status: interview.status,
      endReason: interview.endReason,
      expired: interview.status === 'invited' && mayInviteAgain(interview),
      invitedAt: interview.createdAt.toISO(),
      invitedByItself: interview.invitedById === null,
      // Days, and no time that was used: from the start and the end anybody
      // could tell who had more time. It is the same for everybody.
      expiresAt: interview.status === 'invited' ? interview.expiresAt.toISO() : null,
      startedOn: dayOf(interview.startedAt),
      finishedOn: dayOf(interview.finishedAt),
      person: person && {
        requestedOn: dayOf(interview.personRequestedAt)!,
        answer: person.answer,
        /** Somebody has to act on it. */
        open: active,
      },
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
        ...withSignals(forTeam(signals[answers.indexOf(exchange)])),
      })),
  }))
}
