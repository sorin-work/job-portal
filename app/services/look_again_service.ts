import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import Interview from '#models/interview'
import InterviewScorecard from '#models/interview_scorecard'
import LookAgainRequest from '#models/look_again_request'
import type User from '#models/user'
import InterviewJudgementNotification from '#mails/interview_judgement_notification'
import LookAgainNotification from '#mails/look_again_notification'
import {
  REMIND_DAYS_BEFORE,
  answerDue,
  changedTopics,
  isShown,
  lookAgainState,
  reminderFor,
} from '#domain/look_again'
import { mailAddressesOf } from '#services/company_people'
import {
  endOf,
  judgementOf,
  lastDayToAsk,
  scoresOf,
  type Judgement,
} from '#services/interview_judgement'
import { isAskedFor, isCurrent, isRunning } from '#services/scorecard_service'

/**
 * How an interview was judged, for the candidate, and their request that a
 * person looks at it again. Only for the interview of an application: a
 * general one belongs to no company that could be asked.
 *
 * Every change happens under the lock of the application, then of the
 * interview, and queues its emails in the same transaction. Nothing here
 * moves the application or changes a score, and no model is asked.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class LookAgainRefused extends Error {}

type Trx = TransactionClientContract

/* --------------------------------------------------------------- changing */

type Locked = { application: Application; interview: Interview }

/** Null when the application or its interview is gone. */
async function locked<Result>(
  applicationId: number,
  work: (rows: Locked, trx: Trx) => Promise<Result>
): Promise<Result | null> {
  return db.transaction(async (trx) => {
    const application = await Application.query({ client: trx })
      .where('id', applicationId)
      .forUpdate()
      .preload('job', (q) => q.preload('company'))
      .first()
    const interview = await Interview.query({ client: trx })
      .where('application_id', applicationId)
      .forUpdate()
      .first()
    return application && interview ? work({ application, interview }, trx) : null
  })
}

/**
 * The company lets the candidate read the scorecard before a decision. It
 * cannot be taken back, because it may have been read. False when the
 * candidate can read it already.
 */
export async function releaseScorecard(applicationId: number, by: User): Promise<boolean> {
  const released = await locked(applicationId, async ({ application, interview }, trx) => {
    const card = await InterviewScorecard.query({ client: trx })
      .where('interview_id', interview.id)
      .first()
    if (isRunning(card) || (await isAskedFor(interview))) {
      throw new LookAgainRefused('It is being scored right now. Please look at the result first.')
    }
    if (interview.status !== 'finished' || !isCurrent(card, interview)) {
      throw new LookAgainRefused('There is no finished scorecard to show.')
    }
    if (isShown({ status: application.status, released: card!.releasedAt !== null })) return false
    await card!.merge({ releasedAt: DateTime.now(), releasedById: by.id }).save()
    if (application.candidateEmail) {
      await mail.sendLater(
        new InterviewJudgementNotification(application, interview.id, 'released'),
        { client: trx }
      )
    }
    return true
  })
  if (released === null) throw new LookAgainRefused('There is no finished scorecard to show.')
  return released
}

/** The candidate asks. The decision of the company stays what it is. */
export async function askToLookAgain({ application: { id } }: Judgement, reason: string) {
  const asked = await locked(id, async ({ application, interview }, trx) => {
    const judgement = await judgementOf(application, interview, trx)
    if (judgement?.request) {
      throw new LookAgainRefused('You have asked already. That is possible once per interview.')
    }
    const until = judgement && (await lastDayToAsk(judgement, trx))
    const now = DateTime.now()
    if (!until || until <= now.toJSDate()) {
      throw new LookAgainRefused('Asking is not possible any more.')
    }
    const card = judgement!.card!
    const decision = await endOf(application, trx)
    const judges = [...card.corrections.map((row) => row.correctedById), decision?.changedById]
    const request = await LookAgainRequest.create(
      {
        interviewId: interview.id,
        reason,
        askedAt: now,
        dueAt: DateTime.fromJSDate(answerDue(now.toJSDate())),
        aboutScoredAt: card.scoredAt!,
        scoresBefore: scoresOf(card),
        judgedBy: [...new Set(judges.filter((judge) => typeof judge === 'number'))],
      },
      { client: trx }
    )
    // What they asked about stays readable, also if the application is opened
    // again, and no model scores it once more. It was so since the decision.
    if (!card.releasedAt) await card.merge({ releasedAt: decision?.createdAt ?? now }).save()
    await tellTeam(request, application, 'asked', trx)
    return true
  })
  if (!asked) throw new LookAgainRefused('Asking is not possible any more.')
}

export type Answer = { answer: string; changed: boolean }

/**
 * The company answers, late as well. The scores are corrected the usual way
 * before that; here is only checked that the answer says the same as they do.
 */
export async function answerRequest(applicationId: number, by: User, { answer, changed }: Answer) {
  const answered = await locked(applicationId, async ({ application, interview }, trx) => {
    const request = await LookAgainRequest.query({ client: trx })
      .where('interview_id', interview.id)
      .first()
    if (!request) return null
    if (request.answeredAt) throw new LookAgainRefused('Somebody has answered this already.')
    const { status } = application
    const now = DateTime.now()
    const state = { status, dueAt: request.dueAt.toJSDate(), answeredAt: null }
    if (lookAgainState(state, now.toJSDate()) === 'ended') {
      throw new LookAgainRefused('The candidate has withdrawn, so no answer is needed any more.')
    }

    const card = await InterviewScorecard.query({ client: trx })
      .where('interview_id', interview.id)
      .preload('corrections', (q) => q.where('company_id', application.job.companyId))
      .first()
    // After the interview went on there is another card, and nothing to compare.
    if (card?.topics && card.scoredAt?.toMillis() === request.aboutScoredAt.toMillis()) {
      const topics = changedTopics(request.scoresBefore, scoresOf(card))
      if (changed && !topics.length) {
        throw new LookAgainRefused(
          'Every score is what it was when the candidate asked. Correct the one that you see differently first, or say that nothing changed.'
        )
      }
      if (!changed && topics.length) {
        const which = topics.map((topic) => topic + 1).join(', ')
        throw new LookAgainRefused(
          `Since the candidate asked, the score changed for topic ${which}. Say that something changed.`
        )
      }
    }

    await request
      .merge({
        answer,
        changed,
        answeredAt: now,
        answeredById: by.id,
        answeredByJudge: request.judgedBy.includes(by.id),
      })
      .save()
    if (application.candidateEmail) {
      await mail.sendLater(
        new InterviewJudgementNotification(application, interview.id, 'answered'),
        { client: trx }
      )
    }
    return { late: request.dueAt <= now }
  })
  if (!answered) throw new LookAgainRefused('There is no request to answer.')
  return answered
}

/* -------------------------------------------------------------- reminding */

async function tellTeam(
  request: LookAgainRequest,
  application: Application,
  event: 'asked' | 'soon' | 'late',
  trx: Trx
) {
  const about = { applicationId: application.id }
  const team = await mailAddressesOf(application.job.companyId, 'interviews', about, { trx })
  if (!team.length) return
  await mail.sendLater(new LookAgainNotification(team, application, request, event), {
    client: trx,
  })
}

/**
 * For the scheduler: a reminder before an answer is due and one after it,
 * once each. Also while an advert is hidden or a company suspended, because
 * the page for answering is open to it then as well.
 */
export async function remindOfLookAgain(): Promise<number> {
  const now = DateTime.now()
  const due = await db
    .from('look_again_requests as r')
    .join('interviews as i', 'i.id', 'r.interview_id')
    .join('applications as a', 'a.id', 'i.application_id')
    .whereNull('r.answered_at')
    .whereNull('r.late_told_at')
    .whereNot('a.status', 'withdrawn')
    .where('r.due_at', '<=', now.plus({ days: REMIND_DAYS_BEFORE }).toJSDate())
    .where((q) => q.whereNull('r.reminded_at').orWhere('r.due_at', '<=', now.toJSDate()))
    .orderBy('r.id')
    .select('a.id')
  let reminded = 0
  for (const { id } of due) {
    try {
      const done = await locked(id, async ({ application, interview }, trx) => {
        // Read again under the lock: answered meanwhile, or another scheduler.
        const request = await LookAgainRequest.query({ client: trx })
          .where('interview_id', interview.id)
          .whereNull('answered_at')
          .first()
        if (!request || application.status === 'withdrawn') return false
        const event = reminderFor(
          {
            dueAt: request.dueAt.toJSDate(),
            remindedAt: request.remindedAt?.toJSDate() ?? null,
            lateToldAt: request.lateToldAt?.toJSDate() ?? null,
          },
          now.toJSDate()
        )
        if (!event) return false
        await request.merge(event === 'late' ? { lateToldAt: now } : { remindedAt: now }).save()
        await tellTeam(request, application, event, trx)
        return true
      })
      if (done) reminded += 1
    } catch (error) {
      logger.error({ err: error, application: id }, 'could not remind of a request to look again')
    }
  }
  return reminded
}
