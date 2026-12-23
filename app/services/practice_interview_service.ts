import { DateTime } from 'luxon'
import encryption from '@adonisjs/core/services/encryption'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import vine from '@vinejs/vine'
import env from '#start/env'
import GeneralInterviewGuide from '#models/general_interview_guide'
import PracticeInterview from '#models/practice_interview'
import type User from '#models/user'
import { LlmBadAnswer, LlmFailed, completeJson, completeText, llmBlock } from '#services/llm/index'
import { DEFAULT_GENERAL_GUIDES } from '#domain/general_guides'
import { cleanQuestion } from '#domain/interview'
import { interviewSystemPrompt } from '#domain/interview_prompt'
import { budgetLevel, costFromDollars, monthOf, monthRange, resetText } from '#domain/llm_usage'
import {
  PRACTICE_ANY_TOPICS,
  PRACTICE_BLOCKS,
  PRACTICE_DOUBTFUL_MAX,
  PRACTICE_FIELDS,
  PRACTICE_FIELD_LABELS,
  PRACTICE_HOURS,
  PRACTICE_PER_MONTH_DEFAULT,
  PRACTICE_QUESTIONS,
  PRACTICE_REQUESTS_MAX,
  cleanRemarks,
  practiceBlock,
  type Practice,
  type PracticeBlock,
  type PracticeField,
  type PracticeTopics,
  type Remarks,
} from '#domain/practice_interview'
import {
  practiceQuestionPrompt,
  practiceRemarkPrompt,
  remarkSystemPrompt,
} from '#domain/practice_prompt'

/**
 * Practice interviews. The conversation is not stored: it lives in the page,
 * which sends it back sealed with every answer. The table knows only that
 * somebody practised. See docs/practice-interviews.md.
 */

/** The candidate cannot start or go on; the message is for them. */
export class PracticeRefused extends Error {}

/** A model failed. `counts` says whether the practice is one of the month all the same. */
export class PracticeFailed extends Error {
  constructor(
    readonly reason: unknown,
    readonly counts: boolean
  ) {
    super('A practice interview stopped')
  }
}

export type OpenQuestion = { question: string; seal: string }

/** The site pays, not a company, so this has no company in its context. */
const PURPOSE = 'practice'

const perMonth = () =>
  Math.max(0, Math.floor(env.get('PRACTICE_PER_MONTH') ?? PRACTICE_PER_MONTH_DEFAULT))

/** What all practice interviews cost this month is above what the operator set aside. */
async function budgetIsReached(now: Date) {
  const dollars = env.get('PRACTICE_BUDGET')
  if (dollars === undefined) return false
  const { from, to } = monthRange(monthOf(now))
  const row = await db
    .from('llm_calls')
    .where('purpose', PURPOSE)
    .where('created_at', '>=', from)
    .where('created_at', '<', to)
    .sum('cost as cost')
    .first()
  return budgetLevel(Number(row?.cost ?? 0), costFromDollars(dollars)) === 'reached'
}

async function usedIn(userId: number, now: Date, trx?: TransactionClientContract) {
  const { from, to } = monthRange(monthOf(now))
  const row = await (trx ?? db)
    .from('practice_interviews')
    .where('user_id', userId)
    .where('counts', true)
    .where('created_at', '>=', from)
    .where('created_at', '<', to)
    .count('* as total')
    .first()
  return Number(row?.total ?? 0)
}

/** For the links on other pages: hidden without a model, like everything that needs one. */
export async function practiceOffered() {
  return perMonth() > 0 && (await llmBlock(PURPOSE)) === null
}

export async function practiceStatus(userId: number): Promise<{
  block: PracticeBlock | null
  perMonth: number
  left: number
  /** The day from which there are new ones. */
  resets: string
}> {
  const now = new Date()
  const used = await usedIn(userId, now)
  return {
    block: practiceBlock({
      perMonth: perMonth(),
      available: (await llmBlock(PURPOSE)) === null,
      budgetReached: await budgetIsReached(now),
      used,
    }),
    perMonth: perMonth(),
    left: Math.max(0, perMonth() - used),
    resets: resetText(monthOf(now)),
  }
}

/**
 * The topics of the general interviews that are on, and otherwise those an
 * admin would start from: practising needs no guide to be saved. Only the
 * titles, never what a good answer shows.
 */
export async function practiceTopics(): Promise<PracticeTopics[]> {
  const topicsOf = async (field: PracticeField) => {
    if (field === 'any') return PRACTICE_ANY_TOPICS
    const guide = await GeneralInterviewGuide.current(field)
    const { topics } = guide?.enabled ? guide : DEFAULT_GENERAL_GUIDES[field]
    return topics.map(({ title }) => title)
  }
  return Promise.all(
    PRACTICE_FIELDS.map(async (field) => ({
      field,
      label: PRACTICE_FIELD_LABELS[field],
      topics: await topicsOf(field),
    }))
  )
}

/**
 * Starts one and answers its first question. It is counted before the model is
 * asked, so that two tabs cannot both have the last one, and taken back when
 * no question comes of it. `isThere` says whether anybody still waits.
 */
export async function startPractice(
  user: User,
  about: { field: PracticeField; topic: string },
  isThere: () => boolean
): Promise<OpenQuestion> {
  const { block } = await practiceStatus(user.id)
  if (block) throw new PracticeRefused(PRACTICE_BLOCKS[block])
  const topics = await practiceTopics()
  const offered = topics.find(({ field }) => field === about.field)
  if (!offered?.topics.includes(about.topic)) {
    throw new PracticeRefused('This topic is not there any more. Reload the page and pick another.')
  }

  const row = await db.transaction(async (trx) => {
    await lockUser(user.id, trx)
    if ((await usedIn(user.id, new Date(), trx)) >= perMonth()) {
      throw new PracticeRefused(PRACTICE_BLOCKS.used)
    }
    return PracticeInterview.create({ userId: user.id, counts: true, requests: 1 }, { client: trx })
  })

  const forget = () => db.from('practice_interviews').where('id', row.id).delete()
  const practice: Practice = { field: about.field, topic: about.topic, exchanges: [] }
  try {
    const question = await askQuestion(practice)
    if (!isThere()) await forget()
    return opened(user.id, row.id, practice, question)
  } catch (error) {
    await forget()
    throw new PracticeFailed(error, false)
  }
}

/** Remarks on an answer and, unless that was the last one, the next question. */
export async function answerPractice(
  user: User,
  sent: { seal: string; answer: string; last?: boolean }
): Promise<{ remarks: Remarks; next: OpenQuestion | null }> {
  const sealed = unseal(user.id, sent.seal)
  if (!sealed) {
    throw new PracticeRefused(
      `This practice cannot go on, because it began more than ${PRACTICE_HOURS} hours ago or the page is not complete. Please start a new one.`
    )
  }
  const { id, practice } = sealed
  practice.exchanges.at(-1)!.answer = sent.answer
  const over = sent.last || practice.exchanges.length >= PRACTICE_QUESTIONS

  await claim(user.id, id)
  // Both are waited for, so that a second try never runs next to the first.
  const [remarks, question] = await Promise.allSettled([
    askRemarks(practice),
    over ? null : askQuestion(practice),
  ])
  if (remarks.status === 'rejected' || question.status === 'rejected') {
    const reasons = [remarks, question].flatMap((result) =>
      result.status === 'rejected' ? [result.reason] : []
    )
    const counts = await giveBack(user.id, id, reasons.some(isDoubtful))
    throw new PracticeFailed(reasons[0], counts)
  }
  return {
    remarks: remarks.value,
    next: question.value === null ? null : opened(user.id, id, practice, question.value),
  }
}

/** Taken before the practices, as for every other change of a candidate's data. */
async function lockUser(userId: number, trx: TransactionClientContract) {
  await trx.from('users').where('id', userId).forUpdate().select('id')
}

/**
 * The right to ask the models once more in a practice that has begun. One that
 * was given back after a failure counts again, if there still is one left.
 */
async function claim(userId: number, id: number) {
  await db.transaction(async (trx) => {
    await lockUser(userId, trx)
    const row = await PracticeInterview.query({ client: trx })
      .where('id', id)
      .where('user_id', userId)
      .first()
    if (!row || row.requests >= PRACTICE_REQUESTS_MAX) {
      throw new PracticeRefused('This practice is over. Please start a new one.')
    }
    if (!row.counts && (await usedIn(userId, row.createdAt.toJSDate(), trx)) >= perMonth()) {
      throw new PracticeRefused(
        'You have used all your practice interviews of this month in the meantime, so this one cannot go on.'
      )
    }
    await row.merge({ counts: true, requests: row.requests + 1 }).save()
  })
}

/**
 * A model that fails costs the candidate nothing. When it may have failed
 * because of what the answer says, that is true a few times a month only, or a
 * bad last answer would be a way around the limit. Answers whether it counts.
 */
async function giveBack(userId: number, id: number, doubtful: boolean) {
  return db.transaction(async (trx) => {
    await lockUser(userId, trx)
    const row = await PracticeInterview.query({ client: trx }).where('id', id).first()
    if (!row) return false
    if (doubtful) {
      const { from, to } = monthRange(monthOf(row.createdAt.toJSDate()))
      const before = await trx
        .from('practice_interviews')
        .where('user_id', userId)
        .where('counts', false)
        .where('created_at', '>=', from)
        .where('created_at', '<', to)
        .count('* as total')
        .first()
      if (Number(before?.total ?? 0) >= PRACTICE_DOUBTFUL_MAX) return true
    }
    await row.merge({ counts: false }).save()
    return false
  })
}

function isDoubtful(error: unknown) {
  return (
    error instanceof LlmBadAnswer ||
    (error instanceof LlmFailed &&
      ['refused', 'rejected', 'token_limit', 'empty'].includes(error.reason))
  )
}

async function askQuestion(practice: Practice): Promise<string> {
  const { text } = await completeText({
    purpose: PURPOSE,
    system: interviewSystemPrompt(),
    messages: practiceQuestionPrompt(practice),
    maxTokens: 500,
  })
  const question = cleanQuestion(text)
  if (!question) throw new LlmFailed('empty')
  return question
}

const remarksValidator = vine.compile(
  vine.object({
    clear: vine.string().maxLength(5000).optional(),
    missing: vine.string().maxLength(5000).optional(),
  })
)

async function askRemarks(practice: Practice): Promise<Remarks> {
  const { data } = await completeJson({
    purpose: PURPOSE,
    system: remarkSystemPrompt(),
    messages: practiceRemarkPrompt(practice),
    validator: remarksValidator,
    maxTokens: 600,
  })
  return cleanRemarks(data, practice)
}

type Sealed = { id: number; practice: Practice }

/** For one account only: a seal is of no use to anybody else. */
const sealFor = (userId: number) => `practice-interview:${userId}`

/**
 * The conversation with its new question, as the page gets it. It is encrypted
 * and signed with APP_KEY, so the page can neither change a question nor an
 * answer from before, and it stops working after a few hours.
 */
function opened(userId: number, id: number, practice: Practice, question: string): OpenQuestion {
  const sealed: Sealed = {
    id,
    practice: { ...practice, exchanges: [...practice.exchanges, { question, answer: null }] },
  }
  return { question, seal: encryption.encrypt(sealed, `${PRACTICE_HOURS} hours`, sealFor(userId)) }
}

const unseal = (userId: number, seal: string) => encryption.decrypt<Sealed>(seal, sealFor(userId))

/**
 * For the scheduler: a month that is over needs no count. One that began just
 * before midnight can still go on.
 */
export async function forgetOldPractices(now: DateTime = DateTime.utc()) {
  const before = DateTime.min(now.toUTC().startOf('month'), now.minus({ days: 1 }))
  const [deleted] = await PracticeInterview.query()
    .where('created_at', '<', before.toJSDate())
    .delete()
  return Number(deleted)
}
