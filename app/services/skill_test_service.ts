import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import SkillTest from '#models/skill_test'
import SkillTestAttempt from '#models/skill_test_attempt'
import SkillTestQuestion from '#models/skill_test_question'
import User from '#models/user'
import { timeFor, type MoreTime } from '#domain/adjustments'
import { monthOf } from '#domain/profile'
import { beginBreak, endBreak, forgetBreaks, onBreak } from '#services/adjustments'
import {
  SKILL_TEST_GRACE_SECONDS,
  drawQuestions,
  drawnQuestion,
  endOfAttempt,
  nextStart,
  validUntil,
  wasExcusedRecently,
  withAnswers,
} from '#domain/skill_tests'

/**
 * Taking skill tests. The server keeps the clock: an attempt has an end from
 * the moment it starts, and whatever happens on the page, the answers that
 * are stored by then are what counts.
 *
 * Only the candidate hears how a test went, so nothing here is logged,
 * mailed or counted for anybody else. `shownTests` is the one way out.
 */

/** Something that cannot be done now; the message is for the candidate. */
export class SkillTestRefused extends Error {}

export type SentAnswers = Array<{ question: number; choices: number[] }>

/**
 * Passed tests that are valid today and that the candidate shows: per user,
 * the slug of the skill and the month. Everything that companies see and
 * every match score starts here, the candidate's own included, so that they
 * see the number a company would. Any other result looks like no test.
 */
export async function shownTests(
  userIds: number[],
  trx?: TransactionClientContract
): Promise<Map<number, Map<string, string>>> {
  const rows = await SkillTestAttempt.query({ client: trx })
    .whereIn('user_id', userIds)
    .where('status', 'passed')
    .whereNotNull('shown_at')
    .where('valid_until', '>', new Date())
    .preload('test')
    .orderBy('finished_at')
  const shown = new Map<number, Map<string, string>>()
  for (const row of rows) {
    const mine = shown.get(row.userId) ?? new Map<string, string>()
    mine.set(row.test.slug, monthOf(row.finishedAt!.toJSDate()))
    shown.set(row.userId, mine)
  }
  return shown
}

/** Tests that are switched on and have enough questions to draw from. */
export function offeredTests(trx?: TransactionClientContract) {
  return SkillTest.query({ client: trx })
    .where('enabled', true)
    .whereRaw(
      `question_count <= (
        select count(*) from skill_test_questions
        where skill_test_id = skill_tests.id and retired_at is null
      )`
    )
}

/** The candidate's attempts, newest first; those out of time are ended first. */
export async function attemptsOf(userId: number, trx?: TransactionClientContract) {
  const query = () =>
    SkillTestAttempt.query({ client: trx }).where('user_id', userId).orderBy('id', 'desc')
  const attempts = await query()
  const late = attempts.filter(isOverdue)
  if (!late.length) return attempts
  for (const attempt of late) await changeAttempt(userId, attempt.id, () => {}, trx)
  return query()
}

/** Starts a test, or answers the one that runs already. */
export async function startAttempt(
  userId: number,
  testId: number,
  moreTime: MoreTime = 'none'
): Promise<SkillTestAttempt> {
  return db.transaction(async (trx) => {
    // Two clicks at once make one attempt, and none for an account that is
    // being deleted.
    await User.query({ client: trx }).where('id', userId).forUpdate().firstOrFail()
    const attempts = await attemptsOf(userId, trx)
    const running = attempts.find((attempt) => attempt.status === 'running')
    if (running?.skillTestId === testId) return running
    if (running) throw new SkillTestRefused('Finish the test you have started first.')

    const test = await offeredTests(trx).where('id', testId).first()
    if (!test) throw new SkillTestRefused('This test is not offered at the moment.')
    const mine = attempts.filter((attempt) => attempt.skillTestId === testId)
    if (nextStart(mine.map(facts), new Date())) {
      throw new SkillTestRefused('You cannot take this test again yet.')
    }

    const bank = await SkillTestQuestion.query({ client: trx })
      .where('skill_test_id', testId)
      .whereNull('retired_at')
    const drawn = drawQuestions(
      bank,
      mine.map((attempt) => attempt.questionIds),
      test.questionCount
    )
    const startedAt = DateTime.now()
    return SkillTestAttempt.create(
      {
        userId,
        skillTestId: testId,
        status: 'running',
        startedAt,
        endsAt: startedAt.plus({ minutes: timeFor(test.minutes, moreTime) }),
        questionIds: drawn.map((question) => question.id),
        questions: drawn.map((question) => drawnQuestion(question)),
        answers: drawn.map(() => null),
        needed: test.needed,
      },
      { client: trx }
    )
  })
}

/**
 * Stores what was ticked so far, and ends the test when it is handed in.
 * False when the test was over before this arrived.
 */
export async function saveAnswers(
  userId: number,
  attemptId: number,
  sent: SentAnswers,
  options: { handIn?: boolean } = {}
): Promise<boolean> {
  return changeAttempt(userId, attemptId, async (attempt, trx) => {
    if (attempt.status !== 'running') return false
    if (onBreak(attempt)) throw new SkillTestRefused('You are on a break. Go on first.')
    const answers = withAnswers(attempt.questions!, attempt.answers!, sent)
    if (!answers) throw new SkillTestRefused('These answers do not fit the questions.')
    attempt.answers = answers
    if (options.handIn) await finish(attempt, true, trx)
    return true
  })
}

/**
 * A break: the page has no questions meanwhile, and the end moves by as much.
 * It is over when they are back or when no break is left.
 */
export async function takeBreak(userId: number, attemptId: number) {
  await changeAttempt(userId, attemptId, async (attempt, trx) => {
    if (attempt.status !== 'running' || attempt.endsAt <= DateTime.now()) {
      throw new SkillTestRefused('The time is up.')
    }
    // A second click.
    if (onBreak(attempt)) return
    const test = await SkillTest.findOrFail(attempt.skillTestId, { client: trx })
    const pause = beginBreak(attempt, test.minutes)
    if (!pause) throw new SkillTestRefused('You have used up your breaks.')
    attempt.endsAt = attempt.endsAt.plus({ seconds: pause.seconds })
  })
}

/** Back from a break. After its end this changes nothing: the clock runs already. */
export async function comeBack(userId: number, attemptId: number) {
  await changeAttempt(userId, attemptId, (attempt) => {
    if (attempt.status !== 'running' || !onBreak(attempt)) return
    attempt.endsAt = attempt.endsAt.minus({ seconds: endBreak(attempt) })
  })
}

/** Shows the valid result of a test to companies, or stops showing it. */
export async function setShown(userId: number, testId: number, shown: boolean) {
  const results = () =>
    SkillTestAttempt.query().where({ user_id: userId, skill_test_id: testId, status: 'passed' })
  if (!shown) {
    await results().whereNotNull('shown_at').update({ shown_at: null, updated_at: new Date() })
    return
  }
  const latest = await results()
    .where('valid_until', '>', new Date())
    .orderBy('finished_at', 'desc')
    .first()
  if (!latest) throw new SkillTestRefused('There is no valid result to show.')
  await latest.merge({ shownAt: DateTime.now() }).save()
}

/** For the scheduler: tests whose time is up and that nobody came back to. */
export async function closeOverdueAttempts() {
  const rows = await SkillTestAttempt.query()
    .where('status', 'running')
    .where('ends_at', '<', DateTime.now().minus({ seconds: SKILL_TEST_GRACE_SECONDS }).toJSDate())
  for (const row of rows) {
    // The account may be deleted in between.
    await changeAttempt(row.userId, row.id, () => {}).catch((error) => {
      if ((error as { code?: string }).code === 'E_ROW_NOT_FOUND') return
      logger.error({ err: error, attempt: row.id }, 'could not close a skill test')
    })
  }
  return rows.length
}

/** What the rules in the domain look at. */
export function facts(attempt: SkillTestAttempt) {
  return { status: attempt.status, finishedAt: attempt.finishedAt?.toJSDate() ?? null }
}

function isOverdue(attempt: SkillTestAttempt) {
  return (
    attempt.status === 'running' &&
    attempt.endsAt.plus({ seconds: SKILL_TEST_GRACE_SECONDS }) < DateTime.now()
  )
}

/**
 * Every change of an attempt goes through here: the row is locked, somebody
 * else's is not found, and one whose time is up is ended before anything
 * else happens to it.
 */
async function changeAttempt<T>(
  userId: number,
  attemptId: number,
  work: (attempt: SkillTestAttempt, trx: TransactionClientContract) => Promise<T> | T,
  client?: TransactionClientContract
): Promise<T> {
  const run = async (trx: TransactionClientContract) => {
    const attempt = await SkillTestAttempt.query({ client: trx })
      .where({ id: attemptId, user_id: userId })
      .forUpdate()
      .firstOrFail()
    if (isOverdue(attempt)) await finish(attempt, false, trx)
    const result = await work(attempt, trx)
    await attempt.save()
    return result
  }
  return client ? run(client) : db.transaction(run)
}

/**
 * Counts, and forgets the questions, what was ticked and how much time there
 * was: the number is all that anybody needs from then on.
 */
async function finish(
  attempt: SkillTestAttempt,
  handedIn: boolean,
  trx: TransactionClientContract
) {
  const now = DateTime.now()
  const finishedAt = attempt.endsAt < now ? attempt.endsAt : now
  const earlier = await SkillTestAttempt.query({ client: trx })
    .where({ user_id: attempt.userId, skill_test_id: attempt.skillTestId })
    .whereNot('id', attempt.id)
  const { status, correct } = endOfAttempt({
    questions: attempt.questions!,
    answers: attempt.answers!,
    needed: attempt.needed,
    handedIn,
    excusedBefore: wasExcusedRecently(earlier.map(facts), finishedAt.toJSDate()),
  })
  attempt.merge({
    status,
    correct,
    finishedAt,
    endsAt: finishedAt,
    validUntil: status === 'passed' ? DateTime.fromJSDate(validUntil(finishedAt.toJSDate())) : null,
    questions: null,
    answers: null,
  })
  forgetBreaks(attempt)
}
