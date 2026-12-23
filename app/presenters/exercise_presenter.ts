import type Application from '#models/application'
import CodingAttempt from '#models/coding_attempt'
import CodingExercise from '#models/coding_exercise'
import CodingRun from '#models/coding_run'
import {
  MAX_RUNS,
  passedOf,
  type ExerciseTest,
  type RunStatus,
  type TestResult,
} from '#domain/coding'
import { breakSecondsLeft, isOnBreak } from '#domain/adjustments'
import { renderMarkdown } from '#domain/markdown'
import { isActive } from '#domain/pipeline'
import { dayOf } from '#presenters/interview_presenter'
import { breaksOf, standingChoice } from '#services/adjustments'
import { codeRunner } from '#services/code_runner/registry'
import {
  blockOf,
  findForApplication,
  hasNewClock,
  isLost,
  isRunning,
  maySendAgain,
  secondsLeftOf,
} from '#services/exercise_service'

/**
 * What the candidate's page gets, field by field. Of the hidden tests it gets
 * that there are some, and nothing else: not how many, not what came of them.
 * The task itself comes with the start, and not while the clock is stopped.
 */
export async function exerciseForCandidate(attempt: CodingAttempt) {
  const { application } = attempt
  const current = attempt.exercise ? null : await CodingExercise.findBy('jobId', application.jobId)
  const exercise = attempt.exercise ?? current?.copy() ?? null
  const open = attempt.status === 'invited' || attempt.status === 'active'
  const block = open ? await blockOf(attempt) : null
  const running = await isRunning(attempt)
  const paused = attempt.status === 'active' && !attempt.clockStartedAt && !running
  const now = new Date()
  const breaks = breaksOf(attempt)
  const onBreak = attempt.status === 'active' && isOnBreak(breaks, now)
  const working = attempt.status === 'active' && !block && !paused && !onBreak
  const last = working
    ? await CodingRun.query()
        .where('attempt_id', attempt.id)
        .where('kind', 'run')
        .where('status', 'done')
        .orderBy('id', 'desc')
        .select('id', 'visible_results')
        .first()
    : null

  return {
    id: attempt.id,
    applicationId: application.id,
    status: attempt.status,
    endReason: attempt.endReason,
    block,
    expired: attempt.status === 'invited' && attempt.expiresAt.toJSDate() <= new Date(),
    expiresAt: attempt.expiresAt.toISO(),
    job: {
      title: application.job.title,
      company: application.job.company.name,
    },
    /** The usual limit. What they have themselves is in secondsLeft. */
    minutes: exercise?.minutes ?? 0,
    /** Set where there is a start, and with it a choice. */
    timeChoice:
      attempt.status === 'invited' || hasNewClock(attempt)
        ? await standingChoice(application.candidateId!)
        : null,
    onBreak,
    breakSecondsLeft: onBreak
      ? (attempt.breakUntil!.toMillis() - now.getTime()) / 1000
      : breakSecondsLeft(exercise?.minutes ?? 0, breaks),
    languages: exercise?.languages ?? [],
    hasHiddenTests: (exercise?.hiddenTests.length ?? 0) > 0,
    paused,
    running,
    canRun: codeRunner() !== null,
    secondsLeft: Math.max(0, Math.round(secondsLeftOf(attempt))),
    runsLeft: Math.max(0, MAX_RUNS - attempt.runsUsed),
    task:
      working && exercise
        ? {
            html: renderMarkdown(exercise.text),
            starters: exercise.starters,
            tests: exercise.visibleTests.map(pickTest),
            results: last?.visibleResults?.map(pickResult) ?? null,
          }
        : null,
    // Their own work, except while the clock is stopped.
    written:
      attempt.code !== null && attempt.language && (working || !open)
        ? { language: attempt.language, code: attempt.code }
        : null,
  }
}

const pickTest = ({ name, input, expected }: ExerciseTest) => ({ name, input, expected })
const pickResult = ({ status, output, errors, ms }: TestResult) => ({ status, output, errors, ms })

/** A line about the exercise for the candidate's application page. */
export async function exerciseLinkForCandidate(application: Application) {
  const attempt = await findForApplication(application.id)
  if (!attempt || (attempt.status === 'invited' && !codeRunner())) return null
  return {
    id: attempt.id,
    status: attempt.status,
    expired: attempt.status === 'invited' && maySendAgain(attempt),
    expiresAt: attempt.expiresAt.toISO(),
  }
}

/** Whoever has finished, or cannot go on any more, can be read. */
function isOver(attempt: CodingAttempt, application: Application) {
  return attempt.status === 'finished' || attempt.status === 'declined' || !active(application)
}

const active = (application: Application) =>
  isActive(application.status) && application.candidateId !== null

function statusOf(run: CodingRun): RunStatus {
  return isLost(run) ? (run.kind === 'final' ? 'waiting' : 'unavailable') : run.status
}

function countOf(results: TestResult[] | null) {
  return results && { passed: passedOf(results), total: results.length }
}

/** The state of the exercise next to an application, and whether it can be sent. */
export async function exerciseForEmployer(application: Application) {
  const attempt = await findForApplication(application.id)
  const exercise = await CodingExercise.findBy('jobId', application.jobId)
  const available = codeRunner() !== null
  const offer = {
    available,
    enabled: exercise?.enabled ?? false,
    canInvite:
      available &&
      active(application) &&
      !!exercise?.enabled &&
      (!attempt || maySendAgain(attempt)),
  }
  if (!attempt) return { offer, attempt: null }

  const over = isOver(attempt, application)
  const final = over ? await finalOf(attempt).first() : null
  return {
    offer,
    attempt: {
      status: attempt.status,
      endReason: attempt.endReason,
      expired: attempt.status === 'invited' && maySendAgain(attempt),
      invitedAt: attempt.createdAt.toISO(),
      // Days, and no time that was used: from the start and the end anybody
      // could tell who had more time. It is the same for everybody.
      expiresAt: attempt.status === 'invited' ? attempt.expiresAt.toISO() : null,
      startedOn: dayOf(attempt.startedAt),
      finishedOn: dayOf(attempt.finishedAt),
      declinedOn: dayOf(attempt.declinedAt),
      readable: over && attempt.startedAt !== null,
      final: final && {
        status: statusOf(final),
        visible: countOf(final.visibleResults),
        hidden: countOf(final.hiddenResults),
      },
    },
  }
}

function finalOf(attempt: CodingAttempt) {
  return CodingRun.query()
    .where('attempt_id', attempt.id)
    .where('kind', 'final')
    .orderBy('id', 'desc')
}

/**
 * Everything about one attempt for the team, once it is over: what was handed
 * in, every test with what came of it, and all runs in their order, without
 * when they were: that would tell how long it took. The list holds no code; `openRunId` is the one whose code is wanted.
 */
export async function exerciseReport(application: Application, openRunId: number | null) {
  const summary = await exerciseForEmployer(application)
  const attempt = await CodingAttempt.findBy('applicationId', application.id)
  if (!attempt?.exercise || !summary.attempt?.readable) return { ...summary, report: null }

  const { exercise } = attempt
  const final = await finalOf(attempt).first()
  const runs = await CodingRun.query()
    .where('attempt_id', attempt.id)
    .orderBy('id')
    .select('id', 'kind', 'status', 'language', 'visible_results', 'started_at', 'created_at')
  const opened =
    openRunId && Number.isInteger(openRunId) && openRunId < 2 ** 31
      ? await CodingRun.query().where('attempt_id', attempt.id).where('id', openRunId).first()
      : null
  const withResults = (tests: ExerciseTest[], results: TestResult[] | null) =>
    tests.map((item, index) => ({
      ...pickTest(item),
      result: results?.[index] ? pickResult(results[index]) : null,
    }))

  return {
    ...summary,
    report: {
      html: renderMarkdown(exercise.text),
      language: final?.language ?? attempt.language,
      code: final?.code ?? attempt.code,
      visibleTests: withResults(exercise.visibleTests, final?.visibleResults ?? null),
      hiddenTests: withResults(exercise.hiddenTests, final?.hiddenResults ?? null),
      runs: runs.map((run) => ({
        id: run.id,
        kind: run.kind,
        status: statusOf(run),
        language: run.language,
        visible: countOf(run.visibleResults),
      })),
      openRun: opened && {
        id: opened.id,
        language: opened.language,
        code: opened.code,
        tests: withResults(exercise.visibleTests, opened.visibleResults),
      },
    },
  }
}
