import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import AdvertQuestion from '#models/advert_question'
import Job from '#models/job'
import PublishedAnswer from '#models/published_answer'
import type User from '#models/user'
import AdvertQuestionNotification from '#mails/advert_question_notification'
import QuestionAnsweredNotification from '#mails/question_answered_notification'
import { sameQuestion } from '#domain/advert_answers'
import { KEEP_QUESTIONS_DAYS, QUESTION_LIMITS, questionState } from '#domain/advert_questions'
import { withoutPerson } from '#services/advert_answer_service'
import { mailAddressesOf } from '#services/company_people'

/**
 * Questions about an advert to its team, and what the team publishes of them.
 *
 * Every change happens under the lock of the advert, so that the limits hold
 * and nothing is answered on an advert that closes or is hidden at that moment.
 * Whoever asks is known here and to their own page, and to nobody else: not the
 * team, not the log, not the page of an applicant.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class QuestionRefused extends Error {}

type Trx = TransactionClientContract

/** Whether questions about it can be asked and answered. Needs the company loaded. */
export const takesQuestions = (job: Job) => job.isOpen && !job.hiddenAt && !job.company.isSuspended

async function lockAdvert(id: number, trx: Trx): Promise<Job> {
  return Job.query({ client: trx }).where('id', id).forUpdate().preload('company').firstOrFail()
}

const waiting = (trx?: Trx) =>
  (trx ?? db)
    .from('advert_questions')
    .whereNull('answered_at')
    .whereNull('set_aside_at')
    .whereNull('ended_at')

async function countWaiting(jobId: number, trx?: Trx) {
  const [{ total }] = await waiting(trx).where('job_id', jobId).count('* as total')
  return Number(total)
}

/* -------------------------------------------------------------- the visitor */

export async function askTeam(jobId: number, asker: User, text: string) {
  const question = await withoutPerson(text, asker)
  await db.transaction(async (trx) => {
    // Deleting the account locks this row too, so no question is added behind it.
    await trx.from('users').where('id', asker.id).forUpdate().select('id')
    const job = await lockAdvert(jobId, trx)
    if (!takesQuestions(job)) throw new QuestionRefused('This advert takes no questions any more.')

    const mine = await AdvertQuestion.query({ client: trx }).where({
      job_id: jobId,
      asker_id: asker.id,
    })
    const unanswered = mine.filter((one) => questionState(one, true) === 'open')
    if (unanswered.some((one) => sameQuestion(one.question) === sameQuestion(question))) {
      throw new QuestionRefused('You have asked this already. The team has it.')
    }
    if (unanswered.length >= QUESTION_LIMITS.openEach) {
      throw new QuestionRefused(
        `${QUESTION_LIMITS.openEach} of your questions about this advert wait for an answer. Wait for one, or take one back.`
      )
    }
    if ((await countWaiting(jobId, trx)) >= QUESTION_LIMITS.open) {
      throw new QuestionRefused(
        'The team has a lot of open questions about this advert. Try again in a few days.'
      )
    }

    const created = await AdvertQuestion.create(
      { jobId, askerId: asker.id, question, askedAt: DateTime.now() },
      { client: trx }
    )
    const team = await mailAddressesOf(job.companyId, 'adverts', { jobId }, { trx })
    if (team.length) {
      await mail.sendLater(new AdvertQuestionNotification(team, job, created), { client: trx })
    }
  })
}

/** Theirs, in whatever state. What was published stays. False when there was none. */
export async function takeBack(jobId: number, asker: User, id: number): Promise<boolean> {
  return db.transaction(async (trx) => {
    const question = await AdvertQuestion.query({ client: trx })
      .where({ id, job_id: jobId, asker_id: asker.id })
      .forUpdate()
      .first()
    if (!question) return false
    await forgetItemsOf([id], trx)
    await question.delete()
    return true
  })
}

export function questionsOf(jobId: number, asker: User) {
  return AdvertQuestion.query().where({ job_id: jobId, asker_id: asker.id }).orderBy('id')
}

/* ----------------------------------------------------------------- the team */

async function lockQuestion(jobId: number, id: number, trx: Trx) {
  const job = await lockAdvert(jobId, trx)
  if (job.hiddenAt || job.company.isSuspended) {
    throw new QuestionRefused('This advert is hidden, so questions about it wait.')
  }
  if (!job.isOpen) throw new QuestionRefused('This advert is closed, and its questions with it.')
  const question = await AdvertQuestion.query({ client: trx })
    .where({ id, job_id: jobId })
    .forUpdate()
    .preload('asker')
    .first()
  if (!question) throw new QuestionRefused('This question was taken back.')
  if (question.answeredAt) throw new QuestionRefused('Somebody has answered this already.')
  if (question.setAsideAt) throw new QuestionRefused('Somebody has set this aside already.')
  if (question.endedAt) throw new QuestionRefused('This question ended when the advert closed.')
  return { job, question }
}

export type TeamAnswer = {
  answer: string
  /** The question as it stands on the advert from now on, or null to answer only whoever asked. */
  publishAs: string | null
}

export async function answerQuestion(jobId: number, id: number, by: User, given: TeamAnswer) {
  const { answer, publishAs } = given
  await db.transaction(async (trx) => {
    const { job, question } = await lockQuestion(jobId, id, trx)
    let published: PublishedAnswer | null = null
    if (publishAs !== null) {
      const there = await trx.from('published_answers').where('job_id', jobId).count('* as total')
      if (Number(there[0].total) >= QUESTION_LIMITS.published) {
        throw new QuestionRefused(
          `There are ${QUESTION_LIMITS.published} answers on this advert, and that is the most. Take one off, or put it into the text of the advert.`
        )
      }
      published = await PublishedAnswer.create(
        { jobId, question: publishAs, answer },
        { client: trx }
      )
    }
    await question
      .merge({
        answer,
        answeredAt: DateTime.now(),
        answeredById: by.id,
        publishedAnswerId: published?.id ?? null,
      })
      .save()
    await mail.sendLater(new QuestionAnsweredNotification(question.asker, job, question), {
      client: trx,
    })
  })
}

/** Without an answer. Whoever asked sees it on the advert and gets no email about a no. */
export async function setAside(jobId: number, id: number) {
  await db.transaction(async (trx) => {
    const { question } = await lockQuestion(jobId, id, trx)
    await question.merge({ setAsideAt: DateTime.now() }).save()
  })
}

/** For the team, without a hint at who asked. */
export async function questionsAbout(jobId: number) {
  return AdvertQuestion.query().where('job_id', jobId).preload('answeredBy').orderBy('id')
}

export async function countOpenQuestions(job: Job): Promise<number> {
  return job.isOpen ? countWaiting(job.id) : 0
}

/* -------------------------------------------------------------- by the clock */

/**
 * For the scheduler. Open questions end with their advert, and stay ended when
 * it is put back up; what a model answered about it is forgotten; and questions
 * that have been over for long are deleted. One about a hidden advert waits, in
 * case it is shown again.
 */
export async function tidyAdvertQuestions(now = DateTime.now()): Promise<number> {
  const running = () =>
    db
      .from('jobs')
      .where('status', 'published')
      .where('expires_at', '>', now.toJSDate())
      .select('id')
  const ended = await waiting()
    .whereNotIn('job_id', running())
    .update({ ended_at: now.toJSDate() }, ['id'])
  await db.from('machine_answers').whereNotIn('job_id', running()).delete()
  await db
    .from('advert_questions')
    .whereRaw('coalesce(answered_at, set_aside_at, ended_at) < ?', [
      now.minus({ days: KEEP_QUESTIONS_DAYS }).toJSDate(),
    ])
    .delete()
  return ended.length
}

/* --------------------------------------------------------------- going away */

/** At the bells of the team, where a question would show nothing any more, but count. */
async function forgetItemsOf(ids: number[], trx: Trx) {
  if (!ids.length) return
  await trx
    .from('notifications')
    .where('mail', 'advert_question')
    .whereRaw(`(data->>'questionId')::int = ANY(?)`, [ids])
    .delete()
}

/** Part of deleting an account. What the company published knows nobody and stays. */
export async function forgetQuestionsOf(userId: number, trx: Trx) {
  const rows = await trx.from('advert_questions').where('asker_id', userId).select('id')
  await forgetItemsOf(
    rows.map((row) => row.id),
    trx
  )
  await trx.from('advert_questions').where('asker_id', userId).delete()
}
