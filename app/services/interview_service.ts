import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Application from '#models/application'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import InterviewMessage from '#models/interview_message'
import type User from '#models/user'
import InterviewInvitationNotification from '#mails/interview_invitation_notification'
import type { InterviewUpdate } from '#mails/interview_update_notification'
import {
  ABANDONED_AFTER_HOURS,
  GRACE_SECONDS,
  INTERVIEW_BLOCKS,
  INVITATION_DAYS,
  TERMS_WITH_OWN_MODEL,
  canInviteAgain,
  interviewBlock,
  maxTurns,
  overdue,
  planTurn,
  secondsLeft,
  type InterviewBlock,
  type InterviewEnd,
} from '#domain/interview'
import { timeFor, type MoreTime } from '#domain/adjustments'
import type { Exchange } from '#domain/interview_prompt'
import { monthOf, monthRange } from '#domain/llm_usage'
import { isActive } from '#domain/pipeline'
import { lockCandidateOf, noteStart, settleAttempt } from '#services/general_interview_attempts'
import { currentGuide, isOnHold, subjectOf } from '#services/interview_subject'
import { tellCompany } from '#services/company_news'
import { nextTurn, type NextTurn } from '#services/interviewer'
import { recordSignals, type AnswerFacts } from '#services/interview_signals'
import { recordInterviewEnd } from '#services/webhook_service'
import { allowance, tellOfHeldInterviews } from '#services/billing/allowance'
import { LlmUnavailable, llmAvailable, llmBlock, type LlmContext } from '#services/llm/index'

/** Something that cannot be done now; the message is for the person who tried. */
export class InterviewRefused extends Error {}

/** The company has sent out all interviews of the month that its plan has. */
class InterviewLimitReached extends InterviewRefused {}

/** A turn whose request has not been heard of for this long has died. */
const TURN_STALE_SECONDS = 60
const TURN_HEARTBEAT_MS = 15_000
/** After this many verdicts that could not be used, the model is not asked for more. */
const BAD_VERDICTS_MAX = 2

/* ---------------------------------------------------------------- loading */

function withEverything(trx?: TransactionClientContract) {
  return Interview.query(trx ? { client: trx } : undefined)
    .preload('messages')
    .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
}

/**
 * An interview of this candidate, up to date: one whose time ran out while
 * nobody looked is finished first. 404 for everyone else's.
 */
export async function findForCandidate(userId: number, id: unknown): Promise<Interview> {
  const interview = await withEverything()
    .where('id', Number(id) || 0)
    .where((q) =>
      q
        .where('candidate_id', userId)
        .orWhereHas('application', (own) => own.where('candidate_id', userId))
    )
    .firstOrFail()
  await keepWhilePaused(interview)
  return upToDate(interview)
}

/**
 * An invitation must not run out while its company's budget keeps the
 * candidate from starting. Moved when they look, so that the page is right.
 */
async function keepWhilePaused(interview: Interview) {
  const open = interview.status === 'invited' && interview.expiresAt > DateTime.now()
  if (!open || (await blockOf(interview)) !== 'paused') return
  const until = invitationEnd(true)
  if (until <= interview.expiresAt) return
  await Interview.query()
    .where('id', interview.id)
    .where('status', 'invited')
    .where('expires_at', '<', until.toJSDate())
    .update({ expires_at: until.toJSDate() })
  interview.expiresAt = until
}

/** From now, or from the day on which the budget starts again. */
function invitationEnd(paused: boolean) {
  const now = new Date()
  const from = paused ? monthRange(monthOf(now)).to : now
  return DateTime.fromJSDate(from).plus({ days: INVITATION_DAYS })
}

/** The interview of an application. Whoever calls this has checked the company. */
export async function findForApplication(applicationId: number): Promise<Interview | null> {
  const interview = await withEverything().where('application_id', applicationId).first()
  return interview ? upToDate(interview) : null
}

async function upToDate(interview: Interview): Promise<Interview> {
  if (!isOverdue(interview)) return interview
  await change(interview.id, () => {})
  return withEverything().where('id', interview.id).firstOrFail()
}

/** Why the candidate cannot start or go on, or null. */
export async function blockOf(interview: Interview): Promise<InterviewBlock | null> {
  const { open, onHold } = subjectOf(interview)
  const started = interview.startedAt !== null
  const guide = started ? null : await currentGuide(interview)
  const model = started ? null : await llmBlock('interview', { companyId: companyOf(interview) })
  const block = interviewBlock({
    started,
    applicationActive: open,
    onHold,
    guideEnabled: started || !!guide?.enabled,
    modelAvailable: model !== 'unavailable',
    budgetReached: model === 'budget',
  })
  // No company to speak of.
  return block === 'off' && interview.field ? 'not_offered' : block
}

/** Whose budget it is. Nobody's for a general interview: no company asked for it. */
function companyOf(interview: Interview): number | null {
  return interview.field ? null : interview.application.job.companyId
}

/**
 * Whose model may read the answers of this interview: the company's own only
 * if the candidate agreed to an explanation that said so, and only for an
 * application to that company.
 */
export function modelContext(interview: Interview): LlmContext {
  return {
    companyId: companyOf(interview),
    ownModel: interview.termsVersion >= TERMS_WITH_OWN_MODEL,
  }
}

/** The limit of this interview, in seconds, with the more time somebody chose. */
export function limitOf(interview: Interview) {
  return (interview.minutesAllowed ?? interview.guide?.minutes ?? 0) * 60
}

function clockOf(interview: Interview) {
  return {
    minutes: limitOf(interview) / 60,
    secondsUsed: interview.secondsUsed,
    questionOpenedAt: interview.questionOpenedAt?.toJSDate() ?? null,
  }
}

export function secondsLeftOf(interview: Interview) {
  return secondsLeft(clockOf(interview), new Date())
}

function overdueNow(interview: Interview) {
  if (interview.status !== 'active') return null
  return overdue({ ...clockOf(interview), expiresAt: interview.expiresAt.toJSDate() }, new Date())
}

export function isOverdue(interview: Interview) {
  return overdueNow(interview) !== null
}

/** The question that waits for an answer. */
export function openQuestion(interview: Interview): InterviewMessage | null {
  const last = interview.messages.at(-1)
  return interview.status === 'active' && last?.role === 'interviewer' ? last : null
}

/**
 * There is a question, but its clock is not running: the candidate was not
 * there when it arrived, or was invited again. They have to say that they are
 * back before they see it.
 */
export function isPaused(interview: Interview) {
  return openQuestion(interview) !== null && interview.questionOpenedAt === null
}

/** Somebody who may go on after an end has not chosen their time again yet. */
export function hasNewClock(interview: Interview) {
  return (
    interview.status === 'active' &&
    interview.minutesAllowed === null &&
    interview.secondsUsed === 0 &&
    interview.questionOpenedAt === null
  )
}

/** Whether some request is asking the model for the next question right now. */
export function isWaiting(interview: Interview) {
  return (
    interview.status === 'active' &&
    interview.turnToken !== null &&
    interview.turnAliveAt !== null &&
    interview.turnAliveAt > DateTime.now().minus({ seconds: TURN_STALE_SECONDS })
  )
}

/* --------------------------------------------------------------- changing */

/**
 * Every change goes through here: the row is locked, an interview whose time
 * is up is finished first, and the team hears of an end exactly once, if it
 * is saved. Only database work belongs into `work`, never a model call.
 * Undefined when the interview is gone, because the account was deleted.
 */
export async function change<Result>(
  id: number,
  work: (interview: Interview, trx: TransactionClientContract) => Promise<Result> | Result
): Promise<Result | undefined> {
  return db.transaction(async (trx) => {
    await lockCandidateOf(id, trx)
    const interview = await withEverything(trx).where('id', id).forUpdate().first()
    if (!interview) return undefined
    const wasActive = interview.status === 'active'
    const late = overdueNow(interview)
    if (late) finish(interview, late.reason, late.at)

    const value = await work(interview, trx)
    await interview.save()
    if (wasActive && interview.status === 'finished') {
      await settleAttempt(interview, trx)
      await recordInterviewEnd(interview, trx)
      const early = interview.endReason === 'abandoned' || interview.endReason === 'technical'
      await tellTeam(interview, early ? 'unfinished' : 'finished', trx)
    }
    return value
  })
}

function finish(interview: Interview, reason: InterviewEnd, at = new Date()) {
  interview.status = 'finished'
  interview.endReason = reason
  interview.finishedAt = DateTime.fromJSDate(at)
  stopClock(interview)
  forgetTime(interview)
  interview.turnToken = null
  interview.turnAliveAt = null
}

function stopClock(interview: Interview) {
  if (!interview.questionOpenedAt) return
  const limit = limitOf(interview)
  interview.secondsUsed = Math.min(limit, Math.round(limit - secondsLeftOf(interview)))
  interview.questionOpenedAt = null
}

/** Nothing of a clock that is done with says that it had more time. */
function forgetTime(interview: Interview) {
  interview.minutesAllowed = null
  interview.secondsUsed = Math.min(limitOf(interview), interview.secondsUsed)
}

/* ------------------------------------------------------------- the guide */

/** Whether an advert's applicants can be invited: a guide, switched on, and a model. */
export async function interviewsOffered(guide: InterviewGuide | null, companyId: number) {
  return !!guide?.enabled && (await llmAvailable('interview', { companyId }))
}

/** For a copy of an advert, which starts with the same guide. */
export async function copyGuide(
  fromJobId: number,
  toJobId: number,
  trx: TransactionClientContract
) {
  const guide = await InterviewGuide.query({ client: trx }).where('job_id', fromJobId).first()
  if (!guide) return
  await InterviewGuide.create(
    {
      ...guide.copy(),
      jobId: toJobId,
      enabled: guide.enabled,
      inviteEveryone: guide.inviteEveryone,
    },
    { client: trx }
  )
}

/* ------------------------------------------------------------ inviting */

/**
 * Invites an applicant, or lets someone go on whose invitation ran out or
 * whose interview stopped early. Does not move the application: that stays
 * a click by a person. `promised` is for somebody who was told already that they
 * get an interview; the month's limit was asked about then.
 */
export async function invite(
  application: Application,
  invitedBy: User | null,
  { promised = false } = {}
) {
  await application.load('job', (q) => q.preload('company'))
  const guide = await InterviewGuide.findBy('jobId', application.jobId)
  if (!guide?.enabled) throw new InterviewRefused('Set up and switch on the interview first.')
  const model = await llmBlock('interview', { companyId: application.job.companyId })
  if (model === 'unavailable') {
    throw new InterviewRefused('Interviews need an AI model, and none is set up right now.')
  }
  if (isOnHold(application.job)) {
    throw new InterviewRefused(
      'Nobody can be invited while the advert is hidden or the company is suspended.'
    )
  }
  if (!isActive(application.status) || !application.candidateId || !application.candidateEmail) {
    throw new InterviewRefused('This application is closed, so there is nobody to invite.')
  }

  const existing = await findForApplication(application.id)
  // With the budget used up they are invited all the same, and start later.
  // Whoever has started already does not have to wait.
  const expiresAt = invitationEnd(model === 'budget' && !existing?.startedAt)
  let interview: Interview
  if (existing) {
    const again = await change(existing.id, (row) => {
      if (!mayInviteAgain(row)) return false
      row.expiresAt = expiresAt
      if (row.status === 'finished') {
        row.status = 'active'
        row.endReason = null
        row.finishedAt = null
        row.secondsUsed = 0
        row.turnsTried = 0
        row.badVerdicts = 0
      }
      return true
    })
    if (!again) throw new InterviewRefused('This applicant was invited already.')
    interview = existing
  } else {
    try {
      interview = await db.transaction(async (trx) => {
        if (!promised) {
          const { why } = await allowance(application.job.companyId, 'interviews', { trx })
          if (why) throw new InterviewLimitReached(why)
        }
        return Interview.create(
          {
            applicationId: application.id,
            invitedById: invitedBy?.id ?? null,
            status: 'invited',
            expiresAt,
          },
          { client: trx }
        )
      })
    } catch (error) {
      // Two people of the team clicked at the same time.
      if ((error as { code?: string }).code !== '23505') throw error
      throw new InterviewRefused('This applicant was invited already.')
    }
  }

  await mail.sendLater(
    new InterviewInvitationNotification(application.candidateEmail, {
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      minutes: existing?.guide?.minutes ?? guide.minutes,
      until: expiresAt,
      started: !!existing?.startedAt,
      interviewId: interview.id,
    })
  )
  return { interview, again: existing !== null }
}

export function mayInviteAgain({ status, endReason, expiresAt }: Interview) {
  return canInviteAgain({ status, endReason, expiresAt: expiresAt.toJSDate() }, new Date())
}

/**
 * For adverts that invite everyone who applies. The application is sent
 * already, so a problem here is logged and never shown to the candidate.
 */
export async function inviteOnApplying(application: Application) {
  try {
    const guide = await InterviewGuide.findBy('jobId', application.jobId)
    if (!guide?.inviteEveryone) return false
    await application.load('job')
    if (!(await interviewsOffered(guide, application.job.companyId))) return false
    await invite(application, null)
    return true
  } catch (error) {
    if (error instanceof InterviewLimitReached) {
      await tellOfHeldInterviews(application.job.companyId)
      return false
    }
    logger.error({ err: error, application: application.id }, 'could not invite an applicant')
    return false
  }
}

/* ------------------------------------------------- what the candidate does */

function refuseIfBlocked(block: InterviewBlock | null) {
  if (block) throw new InterviewRefused(INTERVIEW_BLOCKS[block])
}

/**
 * The consent, to the version of the explanation that was on the page. The
 * clock starts with the first question, not here.
 */
export async function start(
  interview: Interview,
  termsVersion: number,
  moreTime: MoreTime = 'none'
) {
  if (interview.status !== 'invited') return
  refuseIfBlocked(await blockOf(interview))
  const guide = await currentGuide(interview)
  if (!guide) return
  await change(interview.id, async (row, trx) => {
    if (row.status !== 'invited') return
    const now = DateTime.now()
    // Nobody is waiting for a general one, so there is nothing to run out.
    if (row.expiresAt <= now && !row.field) {
      throw new InterviewRefused('This invitation has run out. The company can send a new one.')
    }
    row.status = 'active'
    row.guide = guide.copy
    row.guideVersion = guide.version
    row.consentedAt = now
    row.termsVersion = termsVersion
    row.startedAt = now
    row.minutesAllowed = timeFor(guide.copy.minutes, moreTime)
    row.expiresAt = now.plus({ hours: ABANDONED_AFTER_HOURS, minutes: row.minutesAllowed })
    await noteStart(row, trx)
  })
}

/**
 * Stores an answer. The model is asked in a request of its own, so whatever
 * happens to it, the answer is safe. An answer to a question that is not
 * open any more comes from a second tab or click and is left out.
 *
 * `signals` is what the browser noted about the writing. It is stored after
 * the answer and on its own, so nothing about it can cost the answer.
 */
export async function saveAnswer(
  interview: Interview,
  position: number,
  body: string,
  signals?: unknown
) {
  refuseIfBlocked(await blockOf(interview))
  let answered: AnswerFacts | null = null
  const result = await change(interview.id, async (row, trx) => {
    if (row.status !== 'active') return 'over' as const
    const question = openQuestion(row)
    if (!question || question.position !== position) return 'not_open' as const
    const timeUp = secondsLeftOf(row) <= 0
    if (!body && !timeUp) throw new InterviewRefused('Write an answer first.')

    const wasOpen = row.questionOpenedAt !== null
    const usedBefore = row.secondsUsed
    stopClock(row)
    if (body) {
      const answer = await InterviewMessage.create(
        {
          interviewId: row.id,
          position: position + 1,
          role: 'candidate',
          topic: question.topic,
          followUp: question.followUp,
          body,
        },
        { client: trx }
      )
      row.messages.push(answer)
      answered = {
        id: answer.id,
        length: body.length,
        openSeconds: wasOpen ? row.secondsUsed - usedBefore : null,
        termsVersion: row.termsVersion,
      }
    }
    // Over whatever a model would say. Said here, so that it does not hang
    // on another request.
    const plan = body ? planOf(row) : ({ kind: 'end', reason: 'time' } as const)
    if (plan.kind === 'end') finish(row, plan.reason)
    return 'saved' as const
  })
  if (answered) await recordSignals(answered, signals)
  return result
}

function planOf(interview: Interview) {
  const guide = interview.guide!
  return planTurn({
    topics: guide.topics.length,
    maxQuestions: guide.maxQuestions,
    asked: exchangesOf(interview),
    secondsLeft: secondsLeftOf(interview),
    followUps: interview.badVerdicts < BAD_VERDICTS_MAX,
  })
}

/**
 * Makes sure that there is a question to answer: does nothing when one is
 * open, and asks the model otherwise. The turn is claimed with a token under
 * the row lock, the model is asked without any lock, and the answer is only
 * stored by the request whose token still stands. Two tabs therefore get one
 * question. Throws an LlmError when the model fails; calling it again tries
 * again.
 *
 * `stillThere` says whether the candidate is waiting for this answer. The
 * clock of someone who closed the page meanwhile starts when they are back.
 * `moreTime` counts only for a new clock, after the team let them continue.
 */
export async function takeTurn(
  interview: Interview,
  stillThere: () => boolean = () => true,
  moreTime: MoreTime = 'none'
) {
  refuseIfBlocked(await blockOf(interview))
  const token = randomUUID()
  const claimed = await change(interview.id, (row) => {
    if (row.status !== 'active') return null
    if (hasNewClock(row)) row.minutesAllowed = timeFor(row.guide!.minutes, moreTime)
    if (openQuestion(row)) {
      row.questionOpenedAt ??= DateTime.now()
      return null
    }
    if (isWaiting(row)) return null
    const plan = planOf(row)
    if (plan.kind === 'end') {
      finish(row, plan.reason)
      return null
    }
    if (row.turnsTried >= maxTurns(row.guide!.maxQuestions)) {
      finish(row, 'technical')
      return null
    }
    row.turnToken = token
    row.turnAliveAt = DateTime.now()
    row.turnsTried += 1
    return row
  })
  if (!claimed) return

  const mine = () => Interview.query().where('id', interview.id).where('turn_token', token)
  const heartbeat = setInterval(() => {
    mine()
      .update({ turn_alive_at: new Date() })
      .catch((error: unknown) => logger.warn({ err: error }, 'interview turn: no heartbeat'))
  }, TURN_HEARTBEAT_MS)

  let turn: NextTurn
  try {
    turn = await nextTurn(
      {
        job: subjectOf(claimed).job,
        guide: claimed.guide!,
        exchanges: exchangesOf(claimed),
        secondsLeft: secondsLeftOf(claimed),
        followUps: claimed.badVerdicts < BAD_VERDICTS_MAX,
      },
      // The candidate has begun, so a budget does not stop them any more.
      { ...modelContext(claimed), underway: true }
    )
  } catch (error) {
    // A try that never reached a model does not count.
    const tried = claimed.turnsTried - (error instanceof LlmUnavailable ? 1 : 0)
    await mine().update({ turn_token: null, turn_alive_at: null, turns_tried: tried })
    throw error
  } finally {
    clearInterval(heartbeat)
  }

  await change(interview.id, async (row, trx) => {
    // Over, on hold or taken over by another request in the meantime.
    if (row.status !== 'active' || row.turnToken !== token) return
    row.turnToken = null
    row.turnAliveAt = null
    if (turn.badVerdict) row.badVerdicts += 1
    row.connectionName = turn.connectionName ?? row.connectionName
    row.model = turn.model ?? row.model
    const { open, onHold } = subjectOf(row)
    if (!open || onHold) return
    if (turn.kind === 'end') return finish(row, turn.reason)
    await InterviewMessage.create(
      {
        interviewId: row.id,
        position: row.messages.length,
        role: 'interviewer',
        topic: turn.topic,
        followUp: turn.followUp,
        body: turn.text,
        connectionName: turn.connectionName,
        model: turn.model,
        instructions: turn.instructions,
      },
      { client: trx }
    )
    row.questionOpenedAt = stillThere() ? DateTime.now() : null
  })
}

/**
 * "I would rather talk to a person", before or during the interview. The
 * team hears it as a fact; the application is not touched.
 */
export async function askForPerson(interview: Interview) {
  if (interview.field) {
    throw new InterviewRefused('No company is waiting for this interview. You can stop it instead.')
  }
  if (!isActive(interview.application.status)) {
    throw new InterviewRefused(INTERVIEW_BLOCKS.closed)
  }
  const changed = await change(interview.id, async (row, trx) => {
    if (row.status !== 'invited' && row.status !== 'active') return false
    stopClock(row)
    forgetTime(row)
    row.status = 'person'
    row.personRequestedAt = DateTime.now()
    row.personAnswer = null
    row.personAnsweredAt = null
    row.personRemindedAt = null
    row.turnToken = null
    row.turnAliveAt = null
    await tellTeam(row, 'person', trx)
    return true
  })
  return !!changed
}

/* ------------------------------------------------------------- afterwards */

async function tellTeam(
  interview: Interview,
  event: InterviewUpdate,
  trx: TransactionClientContract
) {
  // Nobody is told about a general interview: a company finds it on the
  // applications the candidate attached it to.
  if (interview.field || !isActive(interview.application.status)) return
  await tellCompany({ what: 'interview', event }, interview.applicationId!, trx)
}

/**
 * Finishes the interviews of people who closed the page and did not come
 * back. Reading one does the same; this is for the email to the team, and
 * for everything that waits for the end of an interview.
 */
export async function closeOverdueInterviews(): Promise<number> {
  const open = await Interview.query()
    .where('status', 'active')
    .where((q) =>
      q
        .where(
          'question_opened_at',
          '<',
          DateTime.now().minus({ seconds: GRACE_SECONDS }).toJSDate()
        )
        .orWhere('expires_at', '<=', new Date())
    )
  let closed = 0
  for (const interview of open) {
    if (!isOverdue(interview)) continue
    try {
      await change(interview.id, () => {})
      closed += 1
    } catch (error) {
      logger.error({ err: error, interview: interview.id }, 'could not close an interview')
    }
  }
  return closed
}

/** Question and answer in pairs, in the order they were asked. */
export function exchangesOf(interview: Interview): Exchange[] {
  const pairs: Exchange[] = []
  for (const message of interview.messages) {
    if (message.role === 'interviewer') {
      pairs.push({
        topic: message.topic,
        followUp: message.followUp,
        question: message.body,
        answer: null,
      })
    } else if (pairs.length) pairs.at(-1)!.answer = message.body
  }
  return pairs
}

export type InterviewTranscript = {
  interviewId: number
  /** Null for a general interview. */
  applicationId: number | null
  /** The guide as it was, with what a good answer shows per topic. */
  topics: Array<{ title: string; lookFor: string | null }>
  /** Set when the interview is over; the transcript does not change after it. */
  finishedAt: DateTime | null
  endReason: InterviewEnd | null
  /** `topic` is an index into `topics`. The last answer may be missing. */
  exchanges: Exchange[]
}

/**
 * All that was said in an interview, for scoring it. It holds no name and no
 * contact details, except where the candidate wrote them into an answer.
 */
export async function interviewTranscript(
  interviewId: number
): Promise<InterviewTranscript | null> {
  const interview = await Interview.query().where('id', interviewId).preload('messages').first()
  if (!interview?.guide) return null
  return {
    interviewId: interview.id,
    applicationId: interview.applicationId,
    topics: interview.guide.topics,
    finishedAt: interview.finishedAt,
    endReason: interview.endReason,
    exchanges: exchangesOf(interview),
  }
}
