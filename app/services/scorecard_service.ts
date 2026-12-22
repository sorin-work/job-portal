import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Application from '#models/application'
import CandidateProfile from '#models/candidate_profile'
import Interview from '#models/interview'
import InterviewScorecard from '#models/interview_scorecard'
import InterviewScoreCorrection from '#models/interview_score_correction'
import type User from '#models/user'
import {
  SCORING_BLOCKS,
  SCORING_TRIES,
  minutesUntilNextTry,
  scoringBlock,
  type ScoringBlock,
} from '#domain/scorecard'
import { TERMS_WITH_OWN_MODEL, TERMS_WITH_SCORING } from '#domain/interview'
import type { Person } from '#domain/redaction'
import { isActive } from '#domain/pipeline'
import { interviewTranscript, modelContext } from '#services/interview_service'
import { scoreInterview } from '#services/interview_scorer'
import { ownTarget } from '#services/llm/company_connection'
import {
  LlmError,
  LlmUnavailable,
  errorOfBlock,
  llmBlock,
  type LlmContext,
} from '#services/llm/index'

export { modelContext } from '#services/interview_service'

/** Something that cannot be done now; the message is for the person who tried. */
export class ScoringRefused extends Error {}

/** A run that has not been heard of for this long has died. */
const RUN_STALE_SECONDS = 60
const RUN_HEARTBEAT_MS = 15_000
/** The scheduler has other work too; what is left waits for its next round. */
const ROUND_MAX = 20
const ROUND_MINUTES = 10

/* ---------------------------------------------------------------- reading */

function withCompany(trx?: TransactionClientContract) {
  return Interview.query(trx ? { client: trx } : undefined).preload('application', (q) =>
    q.preload('candidate').preload('job', (job) => job.preload('company'))
  )
}

export function blockOf(interview: Interview): ScoringBlock | null {
  const { application } = interview
  return scoringBlock({
    status: interview.status,
    termsVersion: interview.termsVersion,
    applicationActive: isActive(application.status) && application.candidateId !== null,
    onHold: application.job.hiddenAt !== null || application.job.company.suspendedAt !== null,
  })
}

const sameTime = (a: DateTime | null, b: DateTime | null) =>
  a !== null && b !== null && a.toMillis() === b.toMillis()

/** Whether the card is about everything the candidate wrote. */
export function isCurrent(card: InterviewScorecard | null, interview: Interview) {
  return !!card?.topics && sameTime(card.interviewFinishedAt, interview.finishedAt)
}

export function isRunning(card: InterviewScorecard | null) {
  return (
    !!card?.runToken &&
    card.runAliveAt !== null &&
    card.runAliveAt > DateTime.now().minus({ seconds: RUN_STALE_SECONDS })
  )
}

/** How often the scheduler tried since the interview ended the last time. */
export function triesOf(card: InterviewScorecard | null, interview: Interview) {
  return card && sameTime(card.triesFor, interview.finishedAt) ? card.tries : 0
}

/** Why the last try since then gave no card. */
export function problemOf(card: InterviewScorecard | null, interview: Interview) {
  return card && sameTime(card.triesFor, interview.finishedAt) ? card.problem : null
}

/** The interview of an application with its card. Whoever calls this has checked the company. */
export async function findScorecard(applicationId: number) {
  const interview = await withCompany().where('application_id', applicationId).first()
  if (!interview) return null
  const card = await InterviewScorecard.query()
    .where('interview_id', interview.id)
    .preload('corrections', (q) => q.preload('correctedBy'))
    .first()
  return { interview, card }
}

/* ---------------------------------------------------------------- scoring */

type Run = {
  interviewId: number
  token: string
  finishedAt: DateTime
  person: Person
  context: LlmContext
  byScheduler: boolean
}

/**
 * Every change of a card goes through here. The interview's row is locked, as
 * for every change of the interview itself, so its end cannot move meanwhile.
 * Only database work belongs into `work`, never a model call.
 */
async function change<Result>(
  interviewId: number,
  work: (
    interview: Interview,
    card: InterviewScorecard | null,
    trx: TransactionClientContract
  ) => Promise<Result>
): Promise<Result | null> {
  return db.transaction(async (trx) => {
    const interview = await withCompany(trx).where('id', interviewId).forUpdate().first()
    if (!interview) return null
    const card = await InterviewScorecard.query({ client: trx })
      .where('interview_id', interviewId)
      .first()
    return work(interview, card, trx)
  })
}

/**
 * Takes the right to score an interview, or returns null when there is
 * nothing to do: another run is at it, or the card is there. `replaces` is
 * the `scoredAt` of the card a person wants a new one for, so a second click
 * and a click on a page from before the card do not ask the model again.
 */
async function claim(
  interviewId: number,
  by: { scheduler: true } | { scheduler: false; replaces: string | null }
): Promise<Run | null> {
  return change(interviewId, async (interview, found, trx) => {
    const block = blockOf(interview)
    if (block) {
      if (by.scheduler) return null
      throw new ScoringRefused(SCORING_BLOCKS[block])
    }
    if (isRunning(found)) return null
    if (isCurrent(found, interview)) {
      if (by.scheduler || by.replaces !== found!.scoredAt!.toISO()) return null
    }
    const finishedAt = interview.finishedAt!
    const card = found ?? new InterviewScorecard().merge({ interviewId, tries: 0 })
    if (!found) card.useTransaction(trx)

    // Tries for an earlier end of the interview are over and done with.
    const tries = triesOf(found, interview)
    card.triesFor = finishedAt
    card.tries = tries
    if (tries === 0) {
      card.nextTryAt = null
      card.problem = null
    }
    if (by.scheduler) {
      if (tries >= SCORING_TRIES) return null
      if (card.nextTryAt && card.nextTryAt > DateTime.now()) return null
      // Counted before the model is asked, so that a crash counts as well.
      card.tries = tries + 1
      const pause = minutesUntilNextTry(card.tries)
      card.nextTryAt = pause === null ? null : DateTime.now().plus({ minutes: pause })
    }
    const token = randomUUID()
    card.runToken = token
    card.runAliveAt = DateTime.now()
    await card.save()

    const { application } = interview
    const profile = await CandidateProfile.find(application.candidateId, { client: trx })
    return {
      interviewId,
      token,
      finishedAt,
      byScheduler: by.scheduler,
      context: modelContext(interview),
      person: {
        names: [application.candidateName, application.candidate.fullName],
        phones: [application.candidatePhone, profile?.phone].filter((phone) => !!phone) as string[],
      },
    }
  })
}

/**
 * Asks the model and stores the card, if the claim still stands by then.
 * Never throws: what went wrong is written on the card for the team.
 */
async function run(claimed: Run): Promise<'scored' | 'failed' | 'given_up'> {
  const { interviewId, token } = claimed
  const mine = () =>
    InterviewScorecard.query().where('interview_id', interviewId).where('run_token', token)
  const heartbeat = setInterval(() => {
    mine()
      .update({ run_alive_at: new Date() })
      .catch((error: unknown) => logger.warn({ err: error }, 'scoring: no heartbeat'))
  }, RUN_HEARTBEAT_MS)

  /** The candidate has not withdrawn, gone on or left since. */
  const stillWanted = (interview: Interview | null) =>
    interview !== null &&
    blockOf(interview) === null &&
    sameTime(interview.finishedAt, claimed.finishedAt)

  try {
    const transcript = await interviewTranscript(interviewId)
    const scored =
      transcript &&
      sameTime(transcript.finishedAt, claimed.finishedAt) &&
      (await scoreInterview(
        transcript,
        claimed.person,
        async () => {
          const holds = await mine().first()
          return !!holds && stillWanted(await withCompany().where('id', interviewId).first())
        },
        claimed.context
      ))

    const stored = await change(interviewId, async (interview, card) => {
      if (card?.runToken !== token) return false
      card.runToken = null
      card.runAliveAt = null
      const wanted = !!scored && stillWanted(interview)
      if (wanted) {
        card.merge({
          topics: scored.topics,
          interviewFinishedAt: claimed.finishedAt,
          scoredAt: DateTime.now(),
          connectionName: scored.connectionName,
          model: scored.model,
          tries: 0,
          triesFor: null,
          nextTryAt: null,
          problem: null,
        })
      }
      await card.save()
      return wanted
    })
    return stored ? 'scored' : 'given_up'
  } catch (error) {
    if (!(error instanceof LlmError)) {
      logger.error({ err: error, interview: interviewId }, 'could not score an interview')
    }
    try {
      await mine().update({
        run_token: null,
        run_alive_at: null,
        problem:
          error instanceof LlmError ? error.message : 'Something went wrong while it was scored.',
        // A try that never reached a model does not count.
        ...(claimed.byScheduler && error instanceof LlmUnavailable
          ? { tries: db.raw('tries - 1'), next_try_at: null }
          : {}),
      })
    } catch (problem) {
      // The claim goes stale by itself.
      logger.error({ err: problem, interview: interviewId }, 'could not release a scorecard')
    }
    return 'failed'
  } finally {
    clearInterval(heartbeat)
  }
}

/**
 * "Score now" and "score again". Returns as soon as the work has started:
 * it takes longer than a request should, and the page looks for the result.
 * If this process stops meanwhile, the scheduler takes over. `done` is for
 * those who want to wait.
 */
export async function scoreNow(application: Application, replaces: string | null) {
  const found = await findScorecard(application.id)
  if (!found) throw new ScoringRefused(SCORING_BLOCKS.not_finished)
  const block = await llmBlock('scoring', modelContext(found.interview))
  if (block) throw new ScoringRefused(errorOfBlock(block).message)
  const claimed = await claim(found.interview.id, { scheduler: false, replaces })
  return { started: claimed !== null, done: claimed ? run(claimed) : Promise.resolve(null) }
}

/** Which model an interview waits for, and whether it can be asked at all. */
type Lane = { blocked: boolean; model: string }

async function laneFor(context: LlmContext): Promise<Lane> {
  const own = await ownTarget('scoring', context)
  return {
    blocked: (await llmBlock('scoring', context)) !== null,
    model: own ? `own ${context.companyId}` : 'site',
  }
}

/**
 * Scores what has finished, one after the other: a model on the same machine
 * can rarely do two things at once. When it does not answer for one
 * interview, the others wait for the next round instead of failing as well.
 * A company with a model of its own does not hold up the others, and neither
 * does one that has used up its budget.
 */
export async function scoreFinishedInterviews(): Promise<number> {
  const started = DateTime.now()
  const stale = started.minus({ seconds: RUN_STALE_SECONDS }).toJSDate()
  // Only a list to try: claim() decides, with the row locked.
  const due = await db
    .from('interviews')
    .join('applications', 'applications.id', 'interviews.application_id')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .join('companies', 'companies.id', 'jobs.company_id')
    .leftJoin('interview_scorecards as cards', 'cards.interview_id', 'interviews.id')
    .where('interviews.status', 'finished')
    .where('interviews.terms_version', '>=', TERMS_WITH_SCORING)
    .whereNotIn('applications.status', ['hired', 'rejected', 'withdrawn'])
    .whereNotNull('applications.candidate_id')
    .whereNull('jobs.hidden_at')
    .whereNull('companies.suspended_at')
    .whereRaw('cards.interview_finished_at is distinct from interviews.finished_at')
    .where((q) => q.whereNull('cards.run_token').orWhere('cards.run_alive_at', '<', stale))
    .where((q) =>
      q
        .whereRaw('cards.tries_for is distinct from interviews.finished_at')
        .orWhere((again) =>
          again
            .where('cards.tries', '<', SCORING_TRIES)
            .where((when) =>
              when
                .whereNull('cards.next_try_at')
                .orWhere('cards.next_try_at', '<=', started.toJSDate())
            )
        )
    )
    // Those that failed before come after those nobody has tried.
    .orderByRaw('cards.next_try_at asc nulls first')
    .orderBy('interviews.finished_at')
    .select('interviews.id', 'interviews.terms_version', 'jobs.company_id')

  const lanes = new Map<string, Lane>()
  const failed = new Set<string>()
  let scored = 0
  let tried = 0
  for (const { id, company_id: companyId, terms_version: termsVersion } of due) {
    if (tried >= ROUND_MAX) break
    if (started.plus({ minutes: ROUND_MINUTES }) < DateTime.now()) break
    const ownModel = termsVersion >= TERMS_WITH_OWN_MODEL
    const key = `${companyId} ${ownModel}`
    const lane = lanes.get(key) ?? (await laneFor({ companyId, ownModel }))
    lanes.set(key, lane)
    if (lane.blocked || failed.has(lane.model)) continue
    const claimed = await claim(id, { scheduler: true })
    if (!claimed) continue
    tried += 1
    const result = await run(claimed)
    if (result === 'failed') {
      // Its budget ran out on the way? Then only this company waits.
      const now = await laneFor({ companyId, ownModel })
      if (now.blocked) lanes.set(key, now)
      else failed.add(lane.model)
    }
    if (result === 'scored') scored += 1
  }
  return scored
}

/* ------------------------------------------------------------ correcting */

/**
 * A person's score for one topic, or null for "not enough to say". It stays
 * when the interview is scored again: the model's opinion changed, not the
 * person's. Undefined when there is no such topic.
 */
export async function correctScore(
  application: Application,
  topic: number,
  by: User,
  { score, reason }: { score: number | null; reason: string | null }
) {
  return changeCorrection(application, topic, async (card, trx) => {
    await InterviewScoreCorrection.updateOrCreate(
      { scorecardId: card.id, topic },
      { score, reason, correctedById: by.id, correctedAt: DateTime.now() },
      { client: trx }
    )
    return { suggested: card.topics![topic].score }
  })
}

/** Back to what the model suggests. */
export async function removeCorrection(application: Application, topic: number) {
  return changeCorrection(application, topic, async (card, trx) => {
    const [removed] = await InterviewScoreCorrection.query({ client: trx })
      .where('scorecard_id', card.id)
      .where('topic', topic)
      .delete()
    return Number(removed) > 0 ? { suggested: card.topics![topic].score } : undefined
  })
}

async function changeCorrection<Result>(
  application: Application,
  topic: number,
  work: (card: InterviewScorecard, trx: TransactionClientContract) => Promise<Result>
): Promise<Result | undefined> {
  const found = await findScorecard(application.id)
  if (!found?.card) return undefined
  const result = await change(found.interview.id, async (interview, card, trx) => {
    if (!card?.topics?.[topic]) return undefined
    if (!isCurrent(card, interview)) {
      throw new ScoringRefused(
        'The candidate has continued the interview since. Correct the new scorecard when it is there.'
      )
    }
    return work(card, trx)
  })
  return result ?? undefined
}
