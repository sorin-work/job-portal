import CandidateSkill from '#models/candidate_skill'
import SkillTest from '#models/skill_test'
import type SkillTestAttempt from '#models/skill_test_attempt'
import type SkillTestQuestion from '#models/skill_test_question'
import { breakSecondsLeft, isOnBreak } from '#domain/adjustments'
import { hasSeveralRight, nextStart } from '#domain/skill_tests'
import { breaksOf } from '#services/adjustments'
import { attemptsOf, facts, offeredTests } from '#services/skill_test_service'

/** The tests on offer, and those the candidate has a result of. */
export async function testsFor(userId: number) {
  const attempts = await attemptsOf(userId)
  const offer = await offeredTests()
  const offered = new Set(offer.map((test) => test.id))
  const tests = await SkillTest.query()
    .whereIn('id', [...offered, ...attempts.map((attempt) => attempt.skillTestId)])
    .orderByRaw('lower(name)')
  const skills = await CandidateSkill.query().where('user_id', userId).preload('tag')
  const slugs = new Set(skills.map((skill) => skill.tag.slug))
  return tests.map((test) =>
    serializeSkillTest(test, attempts, {
      offered: offered.has(test.id),
      onProfile: slugs.has(test.slug),
    })
  )
}

/**
 * The tests for certain skills only, for a page that is not about tests. Costs
 * one query where none of the skills has a test, and three otherwise.
 */
export async function testsForSkills(userId: number, slugs: string[], onProfile: Set<string>) {
  const tests = slugs.length ? await SkillTest.query().whereIn('slug', slugs) : []
  if (!tests.length) return new Map<string, ReturnType<typeof serializeSkillTest>>()
  const attempts = await attemptsOf(userId)
  const offer = await offeredTests().whereIn(
    'id',
    tests.map((test) => test.id)
  )
  const offered = new Set(offer.map((test) => test.id))
  return new Map(
    tests.map((test) => [
      test.slug,
      serializeSkillTest(test, attempts, {
        offered: offered.has(test.id),
        onProfile: onProfile.has(test.slug),
      }),
    ])
  )
}

/** What a candidate sees of a test, with how it went for them. */
function serializeSkillTest(
  test: SkillTest,
  attempts: SkillTestAttempt[],
  options: { offered: boolean; onProfile: boolean }
) {
  const mine = attempts.filter((attempt) => attempt.skillTestId === test.id)
  const now = new Date()
  const valid = mine.filter((attempt) => attempt.validUntil && attempt.validUntil.toJSDate() > now)
  return {
    id: test.id,
    name: test.name,
    minutes: test.minutes,
    questionCount: test.questionCount,
    needed: test.needed,
    ...options,
    running: mine.some((attempt) => attempt.status === 'running'),
    startFrom: nextStart(mine.map(facts), now)?.toISOString() ?? null,
    validUntil: valid[0]?.validUntil?.toISO() ?? null,
    shown: valid.some((attempt) => attempt.shownAt !== null),
    /** The newest result is not the one that is shown, after a renewal. */
    shownIsOlder: !valid[0]?.shownAt && valid.some((attempt) => attempt.shownAt !== null),
    results: mine
      .filter((attempt) => attempt.status !== 'running')
      .map((attempt) => ({
        id: attempt.id,
        status: attempt.status,
        correct: attempt.correct ?? 0,
        total: attempt.questionIds.length,
        needed: attempt.needed,
        finishedAt: attempt.finishedAt!.toISO()!,
        validUntil: attempt.validUntil?.toISO() ?? null,
      })),
  }
}

/**
 * A running test for the browser. Field by field: `right` must not be on the
 * page in any form, and "several" only says that there is more than one.
 * During a break there are no questions on it. `minutes` is the usual limit.
 */
export function serializeRunningAttempt(attempt: SkillTestAttempt, minutes: number) {
  const now = new Date()
  const breaks = breaksOf(attempt)
  const resting = isOnBreak(breaks, now)
  const { endsAt, breakUntil } = attempt
  return {
    id: attempt.id,
    secondsLeft: Math.max(0, (endsAt.toMillis() - (resting ? +breakUntil! : +now)) / 1000),
    breakSecondsLeft: resting ? (+breakUntil! - +now) / 1000 : breakSecondsLeft(minutes, breaks),
    onBreak: resting,
    questions: (resting ? [] : attempt.questions!).map((question, index) => ({
      prompt: question.prompt,
      options: question.options,
      several: hasSeveralRight(question),
      chosen: attempt.answers![index] ?? [],
    })),
  }
}

/**
 * The bank for admins. No numbers about who took the test or how it went:
 * with few candidates they would give away a single one.
 */
export function serializeBankTest(test: SkillTest) {
  const active = test.questions.filter((question) => !question.retiredAt).length
  return {
    id: test.id,
    name: test.name,
    enabled: test.enabled,
    questionCount: test.questionCount,
    minutes: test.minutes,
    passPercent: test.passPercent,
    active,
    retired: test.questions.length - active,
  }
}

export function serializeBankQuestion(question: SkillTestQuestion) {
  return {
    id: question.id,
    prompt: question.prompt,
    options: question.options.map(({ text, right }) => ({ text, right })),
    retired: question.retiredAt !== null,
  }
}
