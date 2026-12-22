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
import { TERMS_WITH_SCORING } from '#domain/interview'
import type { Person } from '#domain/redaction'
import { isActive } from '#domain/pipeline'
import { defineJob, dropLowPriority, underway } from '#services/background/queue'
import { interviewTranscript } from '#services/interview_service'
import { scoreInterview } from '#services/interview_scorer'
import { LlmError, LlmUnavailable, llmAvailable } from '#services/llm/index'

/** Something that cannot be done now; the message is for the person who tried. */
export class ScoringRefused extends Error {}

/** A run that has not been heard of for this long has died. */
const RUN_STALE_SECONDS = 60
const RUN_HEARTBEAT_MS = 15_000
/** What is left waits for the next round of the scheduler. */
const ROUND_MAX = 20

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

const askedKey = (interviewId: number) => `scoring:${interviewId}:asked`

/** Somebody asked for a card and a worker will come to it. */
export async function isAskedFor(interview: Interview) {
  return (await underway(askedKey(interview.id))) !== null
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
 * `replaces` is the `scoredAt` of the card a person wants a new one for, so a
 * second click and a click on a page from before the card do not ask the
 * model again.
 */
type AskedBy = { scheduler: true } | { scheduler: false; replaces: string | null }

/** False when another run is at it, or the card is there. */
function isWanted(interview: Interview, card: InterviewScorecard | null, by: AskedBy) {
  if (isRunning(card)) return false
  if (!isCurrent(card, interview)) return true
  return !by.scheduler && by.replaces === card!.scoredAt!.toISO()
}

/** Takes the right to score an interview, or returns null when there is nothing to do. */
async function claim(interviewId: number, by: AskedBy): Promise<Run | null> {
  return change(interviewId, async (interview, found, trx) => {
    if (blockOf(interview) || !isWanted(interview, found, by)) return null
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
      (await scoreInterview(transcript, claimed.person, async () => {
        const holds = await mine().first()
        return !!holds && stillWanted(await withCompany().where('id', interviewId).first())
      }))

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
 * One try. Whether there is another one is decided by the tries on the card,
 * not by the queue, which only starts over when a worker died.
 */
export const scoringJob = defineJob<{ interviewId: number; by: AskedBy }>('scoring', {
  purpose: 'scoring',
  retryAfter: [1],
  async run({ interviewId, by }) {
    const claimed = await claim(interviewId, by)
    if (!claimed) return null
    const result = await run(claimed)
    // When the model does not answer for one interview, the others wait for
    // the next round instead of failing as well.
    if (by.scheduler && result === 'failed') await dropLowPriority('scoring')
    return result
  },
})

/**
 * "Score now" and "score again". Only puts it into the queue, ahead of what
 * the scheduler put there; the page looks for the result.
 */
export async function scoreNow(application: Application, replaces: string | null) {
  const found = await findScorecard(application.id)
  if (!found) throw new ScoringRefused(SCORING_BLOCKS.not_finished)
  if (!(await llmAvailable('scoring'))) throw new ScoringRefused(new LlmUnavailable().message)
  const by: AskedBy = { scheduler: false, replaces }
  const started = await change(found.interview.id, async (interview, card, trx) => {
    const block = blockOf(interview)
    if (block) throw new ScoringRefused(SCORING_BLOCKS[block])
    if (!isWanted(interview, card, by)) return false
    return scoringJob.add(
      { interviewId: interview.id, by },
      { client: trx, userId: application.candidateId, key: askedKey(interview.id) }
    )
  })
  return { started: started === true }
}

/** Queues what has finished and has no card. Returns how many were added. */
export async function queueFinishedInterviews(): Promise<number> {
  if (!(await llmAvailable('scoring'))) return 0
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
    .limit(ROUND_MAX)
    .select('interviews.id', 'applications.candidate_id as candidateId')

  let added = 0
  for (const { id, candidateId } of due) {
    const isNew = await scoringJob.add(
      { interviewId: id, by: { scheduler: true } },
      { userId: candidateId, key: `scoring:${id}`, priority: 'low' }
    )
    if (isNew) added += 1
  }
  return added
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
