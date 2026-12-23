import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Application from '#models/application'
import CodingAttempt from '#models/coding_attempt'
import CodingExercise from '#models/coding_exercise'
import CodingRun from '#models/coding_run'
import type Job from '#models/job'
import type User from '#models/user'
import ExerciseInvitationNotification from '#mails/exercise_invitation_notification'
import ExerciseUpdateNotification, {
  type ExerciseUpdate,
} from '#mails/exercise_update_notification'
import {
  ABANDONED_AFTER_HOURS,
  EXERCISE_BLOCKS,
  GRACE_SECONDS,
  INVITATION_DAYS,
  MAX_RUNS,
  TEST_TIMEOUT_MS,
  canSendAgain,
  judge,
  type AttemptEnd,
  type CodeLanguage,
  type ExerciseBlock,
  type ExerciseCopy,
  type TestResult,
} from '#domain/coding'
import { timeFor, type MoreTime } from '#domain/adjustments'
import { interviewBlock, overdue, secondsLeft } from '#domain/interview'
import { isActive } from '#domain/pipeline'
import { beginBreak, endBreak, forgetBreaks, onBreak } from '#services/adjustments'
import { codeRunner } from '#services/code_runner/registry'
import { mailAddressesOf } from '#services/company_people'
import { RunnerUnavailable } from '#services/code_runner/runner'
import { inBackground } from '#services/identity/background'

/** Something that cannot be done now; the message is for the person who tried. */
export class ExerciseRefused extends Error {}

export const RUNNER_DOWN =
  'Running code does not work at the moment. That is not your fault: your clock is stopped and your code is saved.'

/** Longer than the runner may take, so a run this old belongs to a dead process. */
const RUN_STALE_SECONDS = 120
/** How often the tests of a hand-in may break the runner before a person has to look. */
const FINAL_TRIES = 5
/** The scheduler has other work too; what is left waits for its next round. */
const ROUND_MAX = 50

type Submitted = { language: CodeLanguage; code: string }

/* ---------------------------------------------------------------- loading */

function withEverything(trx?: TransactionClientContract) {
  return CodingAttempt.query(trx ? { client: trx } : undefined).preload('application', (q) =>
    q.preload('job', (job) => job.preload('company'))
  )
}

/**
 * An attempt of this candidate, up to date: one whose time ran out while
 * nobody looked is finished first. 404 for everyone else's.
 */
export async function findForCandidate(userId: number, id: unknown): Promise<CodingAttempt> {
  const attempt = await withEverything()
    .where('id', Number(id) || 0)
    .whereHas('application', (q) => q.where('candidate_id', userId))
    .firstOrFail()
  return upToDate(attempt)
}

/** The attempt of an application. Whoever calls this has checked the company. */
export async function findForApplication(applicationId: number): Promise<CodingAttempt | null> {
  const attempt = await withEverything().where('application_id', applicationId).first()
  return attempt ? upToDate(attempt) : null
}

async function upToDate(attempt: CodingAttempt): Promise<CodingAttempt> {
  if (!overdueNow(attempt)) return attempt
  await change(attempt.id, () => {})
  return withEverything().where('id', attempt.id).firstOrFail()
}

/** Why the candidate cannot start or go on, or null. */
export async function blockOf(attempt: CodingAttempt): Promise<ExerciseBlock | null> {
  const { application } = attempt
  const started = attempt.startedAt !== null
  const exercise = started ? null : await CodingExercise.findBy('jobId', application.jobId)
  // It is told of no budget, so it does not answer with 'paused'.
  return interviewBlock({
    started,
    applicationActive: isActive(application.status) && application.candidateId !== null,
    onHold: isOnHold(application.job),
    guideEnabled: started || !!exercise?.enabled,
    modelAvailable: started || codeRunner() !== null,
  }) as ExerciseBlock | null
}

function isOnHold(job: Job) {
  return job.hiddenAt !== null || job.company.suspendedAt !== null
}

/** The limit of this attempt, in minutes, with the more time somebody chose. */
function minutesOf(attempt: CodingAttempt) {
  return attempt.minutesAllowed ?? attempt.exercise?.minutes ?? 0
}

function clockOf(attempt: CodingAttempt) {
  return {
    minutes: minutesOf(attempt),
    secondsUsed: attempt.secondsUsed,
    questionOpenedAt: attempt.clockStartedAt?.toJSDate() ?? null,
  }
}

export function secondsLeftOf(attempt: CodingAttempt) {
  return secondsLeft(clockOf(attempt), new Date())
}

function overdueNow(attempt: CodingAttempt) {
  if (attempt.status !== 'active') return null
  return overdue({ ...clockOf(attempt), expiresAt: attempt.expiresAt.toJSDate() }, new Date())
}

function staleBefore() {
  return DateTime.now().minus({ seconds: RUN_STALE_SECONDS }).toJSDate()
}

/** A run whose process died before it could say how it ended. */
export function isLost(run: CodingRun) {
  return run.status === 'running' && !!run.startedAt && run.startedAt.toJSDate() < staleBefore()
}

/** Whether the candidate's code is being run right now. */
export async function isRunning(attempt: CodingAttempt, trx?: TransactionClientContract) {
  if (attempt.status !== 'active' || attempt.clockStartedAt) return false
  const run = await CodingRun.query(trx ? { client: trx } : undefined)
    .where('attempt_id', attempt.id)
    .where('kind', 'run')
    .where('status', 'running')
    .where('started_at', '>', staleBefore())
    .first()
  return run !== null
}

/* --------------------------------------------------------------- changing */

/**
 * Every change goes through here: the row is locked, an attempt whose time is
 * up is finished first, and an end has its consequences exactly once: the
 * tests of what was handed in are queued with it, and the team hears of it
 * after it is saved. Never ask the runner inside `work`.
 * Undefined when the attempt is gone, because the account was deleted.
 */
async function change<Result>(
  id: number,
  work: (attempt: CodingAttempt, trx: TransactionClientContract) => Promise<Result> | Result
): Promise<Result | undefined> {
  let ended: CodingAttempt | null = null
  let final: CodingRun | null = null
  const result = await db.transaction(async (trx) => {
    const attempt = await withEverything(trx).where('id', id).forUpdate().first()
    if (!attempt) return undefined
    const wasActive = attempt.status === 'active'
    const late = overdueNow(attempt)
    if (late) finish(attempt, late.reason, late.at)

    const value = await work(attempt, trx)
    await attempt.save()
    if (wasActive && attempt.status === 'finished') {
      ended = attempt
      if (attempt.code && attempt.language) {
        final = await CodingRun.create(
          {
            attemptId: attempt.id,
            kind: 'final',
            status: 'waiting',
            language: attempt.language,
            code: attempt.code,
            tries: 0,
          },
          { client: trx }
        )
      }
    }
    return value
  })
  if (ended) {
    const { endReason } = ended as CodingAttempt
    await tellTeam(ended, endReason === 'abandoned' ? 'unfinished' : 'finished')
  }
  if (final) {
    const { id: runId } = final as CodingRun
    inBackground('run the tests of a hand-in', () => checkFinal(runId))
  }
  return result
}

function finish(attempt: CodingAttempt, reason: AttemptEnd, at = new Date()) {
  attempt.status = 'finished'
  attempt.endReason = reason
  attempt.finishedAt = DateTime.fromJSDate(at)
  stopClock(attempt)
  forgetAdjustments(attempt)
}

/** Nothing of a clock that is done with says that it had more time or breaks. */
function forgetAdjustments(attempt: CodingAttempt) {
  attempt.minutesAllowed = null
  attempt.secondsUsed = Math.min(minutesOf(attempt) * 60, attempt.secondsUsed)
  forgetBreaks(attempt)
}

function stopClock(attempt: CodingAttempt) {
  if (!attempt.clockStartedAt) return
  const limit = minutesOf(attempt) * 60
  attempt.secondsUsed = Math.min(limit, Math.round(limit - secondsLeftOf(attempt)))
  attempt.clockStartedAt = null
}

function refuseIfBlocked(block: ExerciseBlock | null) {
  if (block) throw new ExerciseRefused(EXERCISE_BLOCKS[block])
}

/* ---------------------------------------------------------- the exercise */

/** For a copy of an advert, which starts with the same exercise. */
export async function copyExercise(
  fromJobId: number,
  toJobId: number,
  trx: TransactionClientContract
) {
  const exercise = await CodingExercise.query({ client: trx }).where('job_id', fromJobId).first()
  if (!exercise) return
  await CodingExercise.create(
    { ...exercise.copy(), jobId: toJobId, enabled: exercise.enabled },
    { client: trx }
  )
}

/**
 * Sends the exercise to an applicant, or lets someone go on whose invitation
 * or time ran out. Does not move the application: that stays a click by a
 * person.
 */
export async function invite(application: Application, invitedBy: User) {
  await application.load('job', (q) => q.preload('company'))
  const exercise = await CodingExercise.findBy('jobId', application.jobId)
  if (!exercise?.enabled) throw new ExerciseRefused('Set up and switch on the exercise first.')
  if (!codeRunner()) {
    throw new ExerciseRefused('Exercises need a code runner, and none is set up right now.')
  }
  if (isOnHold(application.job)) {
    throw new ExerciseRefused(
      'Nobody can be invited while the advert is hidden or the company is suspended.'
    )
  }
  if (!isActive(application.status) || !application.candidateId || !application.candidateEmail) {
    throw new ExerciseRefused('This application is closed, so there is nobody to invite.')
  }

  const expiresAt = DateTime.now().plus({ days: INVITATION_DAYS })
  const existing = await findForApplication(application.id)
  let attempt: CodingAttempt
  if (existing) {
    const again = await change(existing.id, (row) => {
      if (!maySendAgain(row)) return false
      row.expiresAt = expiresAt
      if (row.status === 'finished') {
        row.status = 'active'
        row.endReason = null
        row.finishedAt = null
        row.secondsUsed = 0
        row.runsUsed = 0
      }
      return true
    })
    if (!again) throw new ExerciseRefused('This applicant was sent the exercise already.')
    attempt = existing
  } else {
    try {
      attempt = await CodingAttempt.create({
        applicationId: application.id,
        invitedById: invitedBy.id,
        status: 'invited',
        expiresAt,
      })
    } catch (error) {
      // Two people of the team clicked at the same time.
      if ((error as { code?: string }).code !== '23505') throw error
      throw new ExerciseRefused('This applicant was sent the exercise already.')
    }
  }

  await mail.sendLater(
    new ExerciseInvitationNotification(application.candidateEmail, {
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      minutes: existing?.exercise?.minutes ?? exercise.minutes,
      until: expiresAt,
      started: !!existing?.startedAt,
      attemptId: attempt.id,
    })
  )
  return { attempt, again: existing !== null }
}

export function maySendAgain({ status, endReason, expiresAt }: CodingAttempt) {
  return canSendAgain({ status, endReason, expiresAt: expiresAt.toJSDate() }, new Date())
}

/* ------------------------------------------------- what the candidate does */

/** The consent, to the explanation that was on the page. The clock starts here. */
export async function start(
  attempt: CodingAttempt,
  termsVersion: number,
  moreTime: MoreTime = 'none'
) {
  if (attempt.status !== 'invited') return
  refuseIfBlocked(await blockOf(attempt))
  if (!(await codeRunner()?.ready())) {
    throw new ExerciseRefused(
      'Running code does not work at the moment, so this is not a good time to start. Please try again later; nothing has started yet.'
    )
  }
  const exercise = await CodingExercise.findByOrFail('jobId', attempt.application.jobId)
  await change(attempt.id, (row) => {
    if (row.status !== 'invited') return
    const now = DateTime.now()
    if (row.expiresAt <= now) {
      throw new ExerciseRefused('This invitation has run out. The company can send a new one.')
    }
    row.status = 'active'
    row.exercise = exercise.copy()
    row.consentedAt = now
    row.termsVersion = termsVersion
    row.startedAt = now
    row.clockStartedAt = now
    row.minutesAllowed = timeFor(exercise.minutes, moreTime)
    row.expiresAt = now.plus({ hours: ABANDONED_AFTER_HOURS, minutes: row.minutesAllowed })
  })
}

/** Takes over code that was written while the clock ran, and says whether it did. */
function keepCode(attempt: CodingAttempt, { language, code }: Submitted) {
  if (!attempt.clockStartedAt || onBreak(attempt)) return false
  if (!attempt.exercise?.languages.includes(language)) return false
  attempt.language = language
  attempt.code = code
  return true
}

/**
 * Keeps the code of somebody who is still writing, so that it is there when
 * the time runs out with the page closed.
 */
export async function saveCode(attempt: CodingAttempt, submitted: Submitted) {
  refuseIfBlocked(await blockOf(attempt))
  return !!(await change(attempt.id, (row) => row.status === 'active' && keepCode(row, submitted)))
}

/**
 * Runs the code against the visible tests. The clock stands still from here
 * until the results are there, because how long that takes is not up to the
 * candidate. When the runner fails, it stays that way until they go on.
 *
 * Hidden tests are not run here at all: even "2 of 3 passed" would tell
 * something about them, run after run.
 */
export async function runCode(attempt: CodingAttempt, submitted: Submitted) {
  refuseIfBlocked(await blockOf(attempt))
  const run = await change(attempt.id, async (row, trx) => {
    if (row.status !== 'active' || secondsLeftOf(row) <= 0) {
      throw new ExerciseRefused('The time is up.')
    }
    if (await isRunning(row, trx)) throw new ExerciseRefused('Your code is running already.')
    if (!row.clockStartedAt) throw new ExerciseRefused('Your clock is stopped. Go on first.')
    if (onBreak(row)) throw new ExerciseRefused('You are on a break. Go on first.')
    if (row.runsUsed >= MAX_RUNS) {
      throw new ExerciseRefused(`You have used all ${MAX_RUNS} runs. You can still hand it in.`)
    }
    if (!keepCode(row, submitted)) {
      throw new ExerciseRefused('Choose one of the languages of this exercise.')
    }
    stopClock(row)
    row.runsUsed += 1
    return CodingRun.create(
      {
        attemptId: row.id,
        kind: 'run',
        status: 'running',
        ...submitted,
        tries: 1,
        startedAt: DateTime.now(),
      },
      { client: trx }
    )
  })
  if (!run) return

  const { exercise } = await CodingAttempt.findOrFail(attempt.id)
  let results: TestResult[] | null = null
  try {
    const { visible } = await runTests(exercise!, submitted, { hidden: false })
    results = visible
  } catch (error) {
    report(error, run)
  }
  await change(attempt.id, async (row, trx) => {
    await CodingRun.query({ client: trx })
      .where('id', run.id)
      .update({
        status: results ? 'done' : 'unavailable',
        visible_results: results && JSON.stringify(results),
      })
    if (!results) row.runsUsed = Math.max(0, row.runsUsed - 1)
    // Whether they are still on the page does not matter: they have the task.
    else if (row.status === 'active' && !row.clockStartedAt) row.clockStartedAt = DateTime.now()
  })
  if (!results) throw new RunnerUnavailable(RUNNER_DOWN, false)
}

/**
 * Goes on after the runner was down, or after the team gave more time. With
 * `without` they do so although no code can be run. `moreTime` counts only for
 * a new clock, after the team let them continue.
 */
export async function resume(
  attempt: CodingAttempt,
  without: boolean,
  moreTime: MoreTime = 'none'
) {
  refuseIfBlocked(await blockOf(attempt))
  if (attempt.status !== 'active' || attempt.clockStartedAt) return
  if (!without && !(await codeRunner()?.ready())) {
    throw new ExerciseRefused('Running code still does not work. Your clock stays stopped.')
  }
  await change(attempt.id, async (row, trx) => {
    if (row.status !== 'active' || row.clockStartedAt || (await isRunning(row, trx))) return
    if (hasNewClock(row)) row.minutesAllowed = timeFor(row.exercise!.minutes, moreTime)
    row.clockStartedAt = DateTime.now()
  })
}

/** Somebody who may go on after an end has not chosen their time again yet. */
export function hasNewClock(attempt: CodingAttempt) {
  return (
    attempt.status === 'active' &&
    attempt.minutesAllowed === null &&
    attempt.secondsUsed === 0 &&
    attempt.clockStartedAt === null
  )
}

/**
 * A break: the page hides the task and the clock stands still, until they are
 * back or no break is left. A clock that starts in the future does both. What
 * was written comes along, because nothing is taken over during a break.
 */
export async function takeBreak(attempt: CodingAttempt, submitted: Submitted) {
  refuseIfBlocked(await blockOf(attempt))
  await change(attempt.id, (row) => {
    if (row.status !== 'active' || secondsLeftOf(row) <= 0) {
      throw new ExerciseRefused('The time is up.')
    }
    // Stands still already, or a second click.
    if (!row.clockStartedAt || onBreak(row)) return
    keepCode(row, submitted)
    const pause = beginBreak(row, row.exercise!.minutes)
    if (!pause) throw new ExerciseRefused('You have used up your breaks.')
    stopClock(row)
    row.clockStartedAt = pause.until
  })
}

/** Back from a break. After its end this changes nothing: the clock runs already. */
export async function comeBack(attempt: CodingAttempt) {
  refuseIfBlocked(await blockOf(attempt))
  await change(attempt.id, (row) => {
    if (row.status !== 'active' || !onBreak(row)) return
    endBreak(row)
    row.clockStartedAt = DateTime.now()
  })
}

/**
 * The end, by the candidate or by their page when the time is up. It does not
 * need the runner: the tests are run afterwards. While the clock stands still
 * the code from before counts, since nobody may write then.
 */
export async function handIn(attempt: CodingAttempt, submitted: Submitted | null) {
  refuseIfBlocked(await blockOf(attempt))
  return change(attempt.id, (row) => {
    if (row.status !== 'active') return 'over' as const
    if (submitted) keepCode(row, submitted)
    finish(row, secondsLeftOf(row) <= 0 ? 'time' : 'handed_in')
    return 'handed_in' as const
  })
}

/**
 * "I would rather show my work in another way", before or during it. The team
 * hears it as a fact; the application is not touched.
 */
export async function decline(attempt: CodingAttempt) {
  if (!isActive(attempt.application.status)) throw new ExerciseRefused(EXERCISE_BLOCKS.closed)
  const changed = await change(attempt.id, (row) => {
    if (row.status !== 'invited' && row.status !== 'active') return false
    stopClock(row)
    forgetAdjustments(row)
    row.status = 'declined'
    row.declinedAt = DateTime.now()
    return true
  })
  if (changed) await tellTeam(attempt, 'declined')
  return !!changed
}

/* -------------------------------------------------------------- the runner */

/**
 * The code against the tests. The runner gets the inputs only; whether an
 * output is right is decided here.
 */
export async function runTests(
  exercise: ExerciseCopy,
  { language, code }: Submitted,
  options: { hidden: boolean }
): Promise<{ visible: TestResult[]; hidden: TestResult[] }> {
  const runner = codeRunner()
  if (!runner) throw new RunnerUnavailable('no runner is set up', false)
  const tests = [...exercise.visibleTests, ...(options.hidden ? exercise.hiddenTests : [])]
  const outcomes = await runner.run({
    language,
    code,
    inputs: tests.map((item) => item.input),
    timeoutMs: TEST_TIMEOUT_MS,
  })
  const results = tests.map((item, index) => judge(item, outcomes[index]))
  return {
    visible: results.slice(0, exercise.visibleTests.length),
    hidden: results.slice(exercise.visibleTests.length),
  }
}

function report(error: unknown, run: CodingRun) {
  if (error instanceof RunnerUnavailable) {
    logger.warn({ run: run.id, reason: error.message }, 'code runner unavailable')
  } else {
    logger.error({ err: error, run: run.id }, 'could not run code')
  }
}

/** Finals nobody works on, also those of a process that died. */
function waitingFinals() {
  return CodingRun.query()
    .where('kind', 'final')
    .where('tries', '<', FINAL_TRIES)
    .where((q) =>
      q
        .where('status', 'waiting')
        .orWhere((dead) => dead.where('status', 'running').where('started_at', '<', staleBefore()))
    )
}

/**
 * All tests for what was handed in. Claims the run first, so that the request
 * and the scheduler do not both do it. A runner that cannot be reached leaves
 * it waiting, for as long as it takes.
 */
async function checkFinal(runId: number): Promise<'done' | 'down' | 'failed' | 'skipped'> {
  const [claimed] = await waitingFinals()
    .where('id', runId)
    .increment('tries', 1)
    .update({ status: 'running', started_at: new Date() })
  if (!claimed) return 'skipped'
  const run = await CodingRun.find(runId)
  const attempt = run && (await CodingAttempt.find(run.attemptId))
  if (!run || !attempt?.exercise) return 'skipped'

  const mine = () => CodingRun.query().where('id', runId).where('status', 'running')
  try {
    const { visible, hidden } = await runTests(attempt.exercise, run, { hidden: true })
    await mine().update({
      status: 'done',
      visible_results: JSON.stringify(visible),
      hidden_results: JSON.stringify(hidden),
    })
    return 'done'
  } catch (error) {
    report(error, run)
    const down = error instanceof RunnerUnavailable && !error.reached
    // A try that never got there does not count.
    const tries = down ? run.tries - 1 : run.tries
    await mine().update({ status: tries >= FINAL_TRIES ? 'failed' : 'waiting', tries })
    return down ? 'down' : 'failed'
  }
}

/** For the scheduler: the hand-ins whose tests could not be run at once. */
export async function checkHandIns(): Promise<number> {
  if (!codeRunner()) return 0
  // Those that took the whole process down with them each time.
  await CodingRun.query()
    .where('kind', 'final')
    .where('status', 'running')
    .where('started_at', '<', staleBefore())
    .where('tries', '>=', FINAL_TRIES)
    .update({ status: 'failed' })
  const due = await waitingFinals()
    // Code that breaks the runner must not keep the others waiting.
    .orderBy('tries')
    .orderBy('created_at')
    .limit(ROUND_MAX)
    .select('id')
  let done = 0
  for (const { id } of due) {
    const result = await checkFinal(id)
    if (result === 'down') break
    if (result === 'done') done += 1
  }
  return done
}

/* ------------------------------------------------------------- afterwards */

async function tellTeam(attempt: CodingAttempt, event: ExerciseUpdate) {
  const { application } = attempt
  if (!isActive(application.status)) return
  const team = await mailAddressesOf(application.job.companyId, 'interviews', {
    applicationId: application.id,
  })
  if (team.length === 0) return
  await mail.sendLater(
    new ExerciseUpdateNotification(team, application.job.title, application.id, event)
  )
}

/** Finishes the exercises of people who closed the page and did not come back. */
export async function closeOverdueExercises(): Promise<number> {
  const open = await CodingAttempt.query()
    .where('status', 'active')
    .where((q) =>
      q
        .where('clock_started_at', '<', DateTime.now().minus({ seconds: GRACE_SECONDS }).toJSDate())
        .orWhere('expires_at', '<=', new Date())
    )
  let closed = 0
  for (const attempt of open) {
    if (!overdueNow(attempt)) continue
    try {
      await change(attempt.id, () => {})
      closed += 1
    } catch (error) {
      logger.error({ err: error, attempt: attempt.id }, 'could not close an exercise')
    }
  }
  return closed
}
