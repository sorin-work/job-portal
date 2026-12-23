import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import CaseAttempt from '#models/case_attempt'
import CaseDocument from '#models/case_document'
import type Job from '#models/job'
import type User from '#models/user'
import WrittenCase from '#models/written_case'
import CaseInvitationNotification from '#mails/case_invitation_notification'
import CaseUpdateNotification, { type CaseUpdate } from '#mails/case_update_notification'
import CaseWayNotification from '#mails/case_way_notification'
import { PERSON_REMINDER_DAYS, timeFor, type MoreTime } from '#domain/adjustments'
import { interviewBlock, overdue, secondsLeft } from '#domain/interview'
import { isActive } from '#domain/pipeline'
import {
  ABANDONED_AFTER_HOURS,
  CASE_BLOCKS,
  GRACE_SECONDS,
  INVITATION_DAYS,
  canSendAgain,
  type CaseBlock,
  type CaseEnd,
  type WayAnswer,
} from '#domain/written_case'
import { beginBreak, endBreak, forgetBreaks, onBreak } from '#services/adjustments'
import {
  CaseRefused,
  documentsOf,
  sweepCaseFiles,
  type CaseFileKind,
  type StoredPdf,
} from '#services/case_files'
import { mailAddressesOf, mayOpenAdvert, mayOpenApplication } from '#services/company_people'
import { deleteFiles } from '#services/recording_service'
import { stateOf, talksOf } from '#services/talk_facts'

/**
 * What happens to the case of an applicant: the invitation, the clock, the
 * answer and the end. The clock is that of the coding exercises. What people and
 * models say about the answer is in case_reading.ts.
 */

export { CaseRefused } from '#services/case_files'

type Trx = TransactionClientContract

/* ---------------------------------------------------------------- loading */

function withEverything(trx?: Trx) {
  return CaseAttempt.query(trx ? { client: trx } : undefined).preload('application', (q) =>
    q.preload('job', (job) => job.preload('company'))
  )
}

/**
 * An attempt of this candidate, up to date: one whose time ran out while
 * nobody looked is finished first. 404 for everyone else's.
 */
export async function findForCandidate(userId: number, id: unknown): Promise<CaseAttempt> {
  const attempt = await withEverything()
    .where('id', Number(id) || 0)
    .whereHas('application', (q) => q.where('candidate_id', userId))
    .firstOrFail()
  return upToDate(attempt)
}

/** The attempt of an application. Whoever calls this has checked the company. */
export async function findForApplication(applicationId: number): Promise<CaseAttempt | null> {
  const attempt = await withEverything().where('application_id', applicationId).first()
  return attempt ? upToDate(attempt) : null
}

async function upToDate(attempt: CaseAttempt): Promise<CaseAttempt> {
  if (!overdueNow(attempt)) return attempt
  await change(attempt.applicationId, () => {})
  return withEverything().where('id', attempt.id).firstOrFail()
}

/** Why the candidate cannot start or go on, or null. */
export async function blockOf(attempt: CaseAttempt, trx?: Trx): Promise<CaseBlock | null> {
  const { application } = attempt
  const started = attempt.startedAt !== null
  const current = started
    ? null
    : await WrittenCase.findBy('jobId', application.jobId, trx ? { client: trx } : undefined)
  // It is told of no model and of no budget, so it answers with neither.
  return interviewBlock({
    started,
    applicationActive: isOpen(application),
    onHold: isOnHold(application.job),
    guideEnabled: started || !!current?.enabled,
    modelAvailable: true,
  }) as CaseBlock | null
}

export const isOpen = (application: Application) =>
  isActive(application.status) && application.candidateId !== null

export function isOnHold(job: Job) {
  return job.hiddenAt !== null || job.company.suspendedAt !== null
}

/** Whoever has started and has finished, or cannot go on any more, can be read by the team. */
export function isReadable({ status, startedAt, application }: CaseAttempt) {
  const over = status === 'finished' || status === 'declined' || !isOpen(application)
  return over && startedAt !== null
}

/** The limit of this attempt, in minutes, with the more time somebody chose. */
function minutesOf(attempt: CaseAttempt) {
  return attempt.minutesAllowed ?? attempt.task?.minutes ?? 0
}

function clockOf(attempt: CaseAttempt) {
  return {
    minutes: minutesOf(attempt),
    secondsUsed: attempt.secondsUsed,
    questionOpenedAt: attempt.clockStartedAt?.toJSDate() ?? null,
  }
}

export function secondsLeftOf(attempt: CaseAttempt) {
  return secondsLeft(clockOf(attempt), new Date())
}

function overdueNow(attempt: CaseAttempt) {
  if (attempt.status !== 'active') return null
  return overdue({ ...clockOf(attempt), expiresAt: attempt.expiresAt.toJSDate() }, new Date())
}

/** The task is on the page and what they write counts. */
export function isWorking(attempt: CaseAttempt) {
  return attempt.status === 'active' && attempt.clockStartedAt !== null && !onBreak(attempt)
}

/** Somebody who may go on after an end has not chosen their time again yet. */
export function hasNewClock(attempt: CaseAttempt) {
  return attempt.status === 'active' && attempt.clockStartedAt === null
}

/* --------------------------------------------------------------- changing */

/**
 * Every change goes through here. The application is locked and then the
 * attempt, so `work` sees both as they are; an attempt whose time is up is
 * finished first, and the team hears of an end exactly once, in the same
 * transaction. Undefined when there is none, because the account was deleted.
 */
export async function change<Result>(
  applicationId: number,
  work: (attempt: CaseAttempt, trx: Trx) => Promise<Result> | Result
): Promise<Result | undefined> {
  return db.transaction(async (trx) => {
    await trx.from('applications').where('id', applicationId).forUpdate().select('id')
    const attempt = await withEverything(trx)
      .where('application_id', applicationId)
      .forUpdate()
      .first()
    if (!attempt) return undefined
    const wasActive = attempt.status === 'active'
    const late = overdueNow(attempt)
    if (late) finish(attempt, late.reason, late.at)

    const value = await work(attempt, trx)
    await attempt.save()
    if (wasActive && attempt.status === 'finished') {
      await tellTeam(attempt, attempt.endReason === 'abandoned' ? 'unfinished' : 'finished', trx)
    }
    return value
  })
}

function finish(attempt: CaseAttempt, reason: CaseEnd, at = new Date()) {
  attempt.status = 'finished'
  attempt.endReason = reason
  attempt.finishedAt = DateTime.fromJSDate(at)
  stopClock(attempt)
  forgetAdjustments(attempt)
}

/** Nothing of a clock that is done with says that it had more time or breaks. */
function forgetAdjustments(attempt: CaseAttempt) {
  attempt.minutesAllowed = null
  attempt.secondsUsed = Math.min(minutesOf(attempt) * 60, attempt.secondsUsed)
  forgetBreaks(attempt)
}

function stopClock(attempt: CaseAttempt) {
  if (!attempt.clockStartedAt) return
  const limit = minutesOf(attempt) * 60
  attempt.secondsUsed = Math.min(limit, Math.round(limit - secondsLeftOf(attempt)))
  attempt.clockStartedAt = null
}

/** A clock from the beginning, that starts when they do. What they had written stays. */
function giveNewClock(attempt: CaseAttempt) {
  attempt.status = 'active'
  attempt.endReason = null
  attempt.finishedAt = null
  attempt.secondsUsed = 0
}

async function refuseIfBlocked(attempt: CaseAttempt, trx: Trx) {
  const block = await blockOf(attempt, trx)
  if (block) throw new CaseRefused(CASE_BLOCKS[block])
}

/* ---------------------------------------------------- what the team does */

/**
 * Sends the case to an applicant, or lets someone go on whose invitation or
 * time ran out. Does not move the application: that stays a click by a person.
 */
export async function invite(application: Application, invitedBy: User) {
  // An attempt whose time is up is closed first; it can be continued then.
  await findForApplication(application.id)
  return db.transaction(async (trx) => {
    const row = await Application.query({ client: trx })
      .where('id', application.id)
      .forUpdate()
      .preload('job', (q) => q.preload('company'))
      .firstOrFail()
    const current = await WrittenCase.findBy('jobId', row.jobId, { client: trx })
    if (!current?.enabled) throw new CaseRefused('Set up and switch on the case first.')
    if (isOnHold(row.job)) {
      throw new CaseRefused(
        'Nobody can be invited while the advert is hidden or the company is suspended.'
      )
    }
    if (!isOpen(row) || !row.candidateEmail) {
      throw new CaseRefused('This application is closed, so there is nobody to invite.')
    }

    const expiresAt = DateTime.now().plus({ days: INVITATION_DAYS })
    const existing = await CaseAttempt.query({ client: trx })
      .where('application_id', row.id)
      .forUpdate()
      .first()
    if (existing && !maySendAgain(existing)) {
      throw new CaseRefused('This applicant was sent the case already.')
    }
    if (existing?.status === 'finished') giveNewClock(existing)
    const attempt = existing
      ? await existing.merge({ expiresAt }).save()
      : await CaseAttempt.create(
          { applicationId: row.id, invitedById: invitedBy.id, status: 'invited', expiresAt },
          { client: trx }
        )
    await mail.sendLater(
      new CaseInvitationNotification(row.candidateEmail, {
        userId: row.candidateId!,
        name: row.candidateName,
        job: row.job.title,
        company: row.job.company.name,
        minutes: attempt.task?.minutes ?? current.minutes,
        until: expiresAt,
        started: attempt.startedAt !== null,
        attemptId: attempt.id,
      }),
      { client: trx }
    )
    return { attempt, again: existing !== null }
  })
}

export function maySendAgain({ status, endReason, expiresAt }: CaseAttempt) {
  return canSendAgain({ status, endReason, expiresAt: expiresAt.toJSDate() }, new Date())
}

/* ------------------------------------------------- what the candidate does */

/**
 * The consent, to the explanation that was on the page, which also said whether
 * a model may suggest scores. The clock starts here, with a copy of the case.
 */
export async function start(
  attempt: CaseAttempt,
  { terms, toldOfModel, moreTime }: { terms: number; toldOfModel: boolean; moreTime: MoreTime }
) {
  await change(attempt.applicationId, async (row, trx) => {
    if (row.status !== 'invited') return
    await refuseIfBlocked(row, trx)
    const now = DateTime.now()
    if (row.expiresAt <= now) {
      throw new CaseRefused('This invitation has run out. The company can send a new one.')
    }
    // Locked, so that no document changes between here and the copy.
    const current = await WrittenCase.query({ client: trx })
      .where('job_id', row.application.jobId)
      .forUpdate()
      .firstOrFail()
    const documents = await documentsOf(current.id, trx)
    row.merge({
      status: 'active',
      task: {
        title: current.title,
        text: current.text,
        minutes: current.minutes,
        points: current.points,
        documents: documents.map(({ id, title, kind }) => ({ id, title, kind })),
      },
      consentedAt: now,
      termsVersion: terms,
      toldOfModel,
      startedAt: now,
      clockStartedAt: now,
      minutesAllowed: timeFor(current.minutes, moreTime),
    })
    row.expiresAt = now.plus({ hours: ABANDONED_AFTER_HOURS, minutes: row.minutesAllowed! })
  })
}

/** Takes over text that was written while the clock ran, and says whether it did. */
function keepText(attempt: CaseAttempt, text: string) {
  if (!isWorking(attempt)) return false
  attempt.answer = text
  attempt.answerSavedAt = DateTime.now()
  return true
}

/**
 * Keeps the text of somebody who is still writing, so that it is there when the
 * time runs out with the page closed.
 */
export async function saveText(attempt: CaseAttempt, text: string) {
  return !!(await change(attempt.applicationId, async (row, trx) => {
    await refuseIfBlocked(row, trx)
    return keepText(row, text)
  }))
}

/** A file that was checked and stored. It replaces the one before. */
export async function keepFile(attempt: CaseAttempt, file: StoredPdf) {
  try {
    const kept = await change(attempt.applicationId, async (row, trx) => {
      await refuseIfBlocked(row, trx)
      if (!isWorking(row)) throw new CaseRefused('The time is up, so the file was not taken.')
      const before = row.fileKey
      row.merge(file)
      return { before }
    })
    const unwanted = kept ? kept.before : file.fileKey
    if (unwanted) await deleteFiles([unwanted])
  } catch (error) {
    await deleteFiles([file.fileKey])
    throw error
  }
}

export async function removeFile(attempt: CaseAttempt) {
  const key = await change(attempt.applicationId, async (row, trx) => {
    await refuseIfBlocked(row, trx)
    if (!isWorking(row)) return null
    const before = row.fileKey
    row.merge({ fileKey: null, fileName: null, fileSize: null })
    return before
  })
  if (key) await deleteFiles([key])
}

/** Starts the new clock after the team let them continue. */
export async function resume(attempt: CaseAttempt, moreTime: MoreTime) {
  await change(attempt.applicationId, async (row, trx) => {
    await refuseIfBlocked(row, trx)
    if (!hasNewClock(row)) return
    row.minutesAllowed = timeFor(row.task!.minutes, moreTime)
    row.clockStartedAt = DateTime.now()
  })
}

/**
 * A break: the page hides the task and the clock stands still, until they are
 * back or no break is left. A clock that starts in the future does both. What
 * was written comes along, because nothing is taken over during a break.
 */
export async function takeBreak(attempt: CaseAttempt, text: string | null) {
  await change(attempt.applicationId, async (row, trx) => {
    await refuseIfBlocked(row, trx)
    if (row.status !== 'active' || secondsLeftOf(row) <= 0) {
      throw new CaseRefused('The time is up.')
    }
    // Stands still already, or a second click.
    if (!isWorking(row)) return
    if (text !== null) keepText(row, text)
    const pause = beginBreak(row, row.task!.minutes)
    if (!pause) throw new CaseRefused('You have used up your breaks.')
    stopClock(row)
    row.clockStartedAt = pause.until
  })
}

/** Back from a break. After its end this changes nothing: the clock runs already. */
export async function comeBack(attempt: CaseAttempt) {
  await change(attempt.applicationId, async (row, trx) => {
    await refuseIfBlocked(row, trx)
    if (row.status !== 'active' || !onBreak(row)) return
    endBreak(row)
    row.clockStartedAt = DateTime.now()
  })
}

/**
 * The end, by the candidate or by their page when the time is up. Without a text
 * the one that was saved counts, and so it does while the clock stands still,
 * since nobody may write then.
 */
export async function handIn(attempt: CaseAttempt, text: string | null) {
  return change(attempt.applicationId, async (row, trx) => {
    await refuseIfBlocked(row, trx)
    if (row.status !== 'active') return 'over' as const
    if (text !== null) keepText(row, text)
    finish(row, secondsLeftOf(row) <= 0 ? 'time' : 'handed_in')
    return 'handed_in' as const
  })
}

/* ------------------------------------------------------------ another way */

/**
 * "I would rather show my work in another way", before or during it. The team
 * hears it as a request that waits for an answer, and nothing about why. The
 * application is not touched.
 */
export async function decline(attempt: CaseAttempt) {
  return !!(await change(attempt.applicationId, async (row, trx) => {
    if (!isOpen(row.application)) throw new CaseRefused(CASE_BLOCKS.closed)
    if (row.status !== 'invited' && row.status !== 'active') return false
    stopClock(row)
    forgetAdjustments(row)
    row.merge({
      status: 'declined',
      declinedAt: DateTime.now(),
      wayAnswer: null,
      wayAnsweredAt: null,
      wayRemindedAt: null,
    })
    await tellTeam(row, 'declined', trx)
    return true
  }))
}

/** How the request stands, for both sides. */
export type WayState = {
  /** `talk` when times were offered, whatever became of them. */
  answer: WayAnswer | 'talk' | null
  talkId: number | null
}

/**
 * Times for a talk that were offered since then, or a talk that was under way
 * already, are an answer. One that the company called off is none.
 */
export async function wayStateOf(attempt: CaseAttempt): Promise<WayState> {
  const { applicationId, declinedAt, wayAnswer } = attempt
  const talks = await talksOf(applicationId)
  const talk = talks.find((one) => {
    const state = stateOf(one)
    if (state === 'open' || state === 'booked') return true
    return declinedAt !== null && one.createdAt >= declinedAt && one.cancelledBy !== 'team'
  })
  return talk ? { answer: 'talk', talkId: talk.id } : { answer: wayAnswer, talkId: null }
}

/** Not in the middle of it: they have read the task, and the clock was stopped. */
export function canTakeBack({ status, startedAt, wayAnswer }: CaseAttempt) {
  return status === 'declined' && startedAt === null && wayAnswer === null
}

/** The invitation did not run while the request was waiting. */
function endAfterWaiting({ expiresAt, declinedAt }: CaseAttempt) {
  const waited = DateTime.now().diff(declinedAt!).milliseconds
  return expiresAt.plus({ milliseconds: Math.max(0, waited) })
}

/** The candidate takes the case after all. False when it is too late for that. */
export async function takeBack(attempt: CaseAttempt): Promise<boolean> {
  return !!(await change(attempt.applicationId, (row) => {
    if (!canTakeBack(row)) return false
    row.expiresAt = endAfterWaiting(row)
    row.merge({ status: 'invited', declinedAt: null, wayRemindedAt: null })
    return true
  }))
}

/**
 * The answer of the team, unless it offers a talk. With `case` the applicant can
 * take it after all, or go on with a new clock when they had started. Whoever
 * calls this has checked the company.
 */
export async function answerWay(application: Application, answer: WayAnswer) {
  await change(application.id, async (row, trx) => {
    const { job, candidateId, candidateEmail, candidateName } = row.application
    if (!isOpen(row.application) || !candidateEmail) {
      throw new CaseRefused('This application is closed, so there is nobody to answer.')
    }
    // "In touch" can still turn into the case, when both agree on it.
    if (row.status !== 'declined' || row.wayAnswer === answer) {
      throw new CaseRefused('This was answered already.')
    }
    if (answer === 'case') {
      if (await blockOf(row, trx)) {
        throw new CaseRefused('The case cannot be done at the moment: it is off or on hold.')
      }
      row.expiresAt = DateTime.max(
        endAfterWaiting(row),
        DateTime.now().plus({ days: INVITATION_DAYS })
      )
      if (row.startedAt) giveNewClock(row)
      else row.status = 'invited'
    }
    row.merge({ wayAnswer: answer, wayAnsweredAt: DateTime.now() })
    await mail.sendLater(
      new CaseWayNotification(candidateEmail, {
        userId: candidateId!,
        name: candidateName,
        job: job.title,
        company: job.company.name,
        answer,
        until: row.expiresAt,
        attemptId: row.id,
      }),
      { client: trx }
    )
  })
}

/* ------------------------------------------------------------- afterwards */

async function tellTeam(attempt: CaseAttempt, event: CaseUpdate, trx: Trx) {
  const { application } = attempt
  if (!isActive(application.status)) return
  const team = await mailAddressesOf(
    application.job.companyId,
    'interviews',
    { applicationId: application.id },
    { trx }
  )
  if (team.length === 0) return
  await mail.sendLater(
    new CaseUpdateNotification(team, application.job.title, application.id, event),
    { client: trx }
  )
}

/** Finishes the cases of people who closed the page and did not come back. */
async function closeOverdue(): Promise<number> {
  const open = await CaseAttempt.query()
    .where('status', 'active')
    .where((q) =>
      q
        .where('clock_started_at', '<', DateTime.now().minus({ seconds: GRACE_SECONDS }).toJSDate())
        .orWhere('expires_at', '<=', new Date())
    )
    .orderBy('id')
  let closed = 0
  for (const attempt of open) {
    if (!overdueNow(attempt)) continue
    try {
      await change(attempt.applicationId, () => {})
      closed += 1
    } catch (error) {
      logger.error({ err: error, attempt: attempt.id }, 'could not close a case')
    }
  }
  return closed
}

/** A reminder to the team, once per request for another way that nobody has answered. */
async function remindOfRequests(): Promise<number> {
  const since = DateTime.now().minus({ days: PERSON_REMINDER_DAYS }).toJSDate()
  const due = await withEverything()
    .where('status', 'declined')
    .whereNull('way_answer')
    .whereNull('way_reminded_at')
    .where('declined_at', '<=', since)
    .orderBy('id')
  let reminded = 0
  for (const attempt of due) {
    const { application } = attempt
    if (!isOpen(application) || isOnHold(application.job)) continue
    try {
      const { answer } = await wayStateOf(attempt)
      if (answer) continue
      const mine = await change(attempt.applicationId, async (row, trx) => {
        // Another scheduler, or an answer in the meantime.
        if (row.status !== 'declined' || row.wayAnswer || row.wayRemindedAt) return false
        row.wayRemindedAt = DateTime.now()
        await tellTeam(row, 'declined_reminder', trx)
        return true
      })
      if (mine) reminded += 1
    } catch (error) {
      logger.error({ err: error, attempt: attempt.id }, 'could not remind of a request')
    }
  }
  return reminded
}

/**
 * For the scheduler, everything about cases that goes by the clock. Answers how
 * much there was of each.
 */
export async function tendCases() {
  const { queueSuggestions } = await import('#services/case_reading')
  return {
    closed: await closeOverdue(),
    reminded: await remindOfRequests(),
    queued: await queueSuggestions(),
    files: await sweepCaseFiles(),
  }
}

/* ----------------------------------------------------------------- opening */

/**
 * The file somebody may open right now, whatever they could when the link was
 * made. A candidate has the documents while their clock runs and their own file
 * also afterwards, neither during a break. The team reads an answer once it is
 * over; interviewers have no right to it.
 */
export async function fileToOpen(kind: CaseFileKind, id: number, user: User) {
  if (kind === 'answer') {
    const row = await withEverything().where('id', id).first()
    const attempt = row && (await upToDate(row))
    if (!attempt?.fileKey) return null
    const allowed =
      attempt.application.candidateId === user.id
        ? attempt.status !== 'active' || (isWorking(attempt) && !(await blockOf(attempt)))
        : isReadable(attempt) &&
          (await mayOpenApplication(user, 'applicants.whole', attempt.applicationId))
    return allowed ? { key: attempt.fileKey, name: attempt.fileName! } : null
  }

  const document = await CaseDocument.query()
    .where('id', id)
    .whereNotNull('file_key')
    .preload('case', (q) => q.preload('job'))
    .first()
  if (!document) return null
  const file = { key: document.fileKey!, name: document.fileName! }
  const { job } = document.case
  if (await mayOpenAdvert(user, 'adverts.edit', job)) return file
  if (!user.isCandidate) return null
  const mine = await withEverything()
    .where('status', 'active')
    .whereHas('application', (q) => q.where('candidate_id', user.id).where('job_id', job.id))
    .first()
  const attempt = mine && (await upToDate(mine))
  const reading =
    !!attempt?.task?.documents.some((copy) => copy.id === id) &&
    isWorking(attempt) &&
    !(await blockOf(attempt))
  return reading ? file : null
}
