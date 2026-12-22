import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import SkillTest from '#models/skill_test'
import SkillTestQuestion from '#models/skill_test_question'
import { skillProblem } from '#domain/profile'
import { tagSlug } from '#domain/slug'
import {
  SKILL_QUESTION_LIMITS,
  questionKey,
  questionProblem,
  type SkillQuestionInput,
} from '#domain/skill_tests'

/** The question banks, for admins. */

export class SkillBankRefused extends Error {
  constructor(
    /** The field of the form the message belongs to. */
    readonly field: string,
    message: string
  ) {
    super(message)
  }
}

export type SkillTestInput = Pick<
  SkillTest,
  'name' | 'enabled' | 'questionCount' | 'minutes' | 'passPercent'
>

export async function createTest(input: SkillTestInput, trx?: TransactionClientContract) {
  const problem = skillProblem(input)
  if (problem) throw new SkillBankRefused('name', problem.message)
  const slug = tagSlug(input.name)
  const taken = () => new SkillBankRefused('name', 'There is a test for this skill already.')
  if (await SkillTest.query({ client: trx }).where('slug', slug).first()) throw taken()
  try {
    return await SkillTest.create({ ...input, slug }, { client: trx })
  } catch (error) {
    // Two admins at once.
    if ((error as { code?: string }).code === '23505') throw taken()
    throw error
  }
}

export async function updateTest(test: SkillTest, input: SkillTestInput) {
  // The results belong to the skill, so it cannot become another one.
  if (tagSlug(input.name) !== test.slug) {
    throw new SkillBankRefused(
      'name',
      'Only the spelling can change, because results belong to this skill. Add a test for another skill.'
    )
  }
  return test.merge(input).save()
}

/**
 * Adds questions and leaves out those the bank has already, retired ones
 * included. Answers how many were added.
 */
export async function addQuestions(
  testId: number,
  questions: SkillQuestionInput[],
  client?: TransactionClientContract
): Promise<number> {
  return changeBank(testId, client, async (existing, trx) => {
    const known = new Set(existing.map((question) => questionKey(question.prompt)))
    const fresh = questions.filter((question) => !known.has(questionKey(question.prompt)))
    for (const question of fresh) refuse(questionProblem(question))
    if (existing.length + fresh.length > SKILL_QUESTION_LIMITS.perBank) {
      refuse(
        `A test holds up to ${SKILL_QUESTION_LIMITS.perBank} questions, retired ones included.`
      )
    }
    await SkillTestQuestion.createMany(
      fresh.map(({ prompt, options }) => ({ skillTestId: testId, prompt, options })),
      { client: trx }
    )
    return fresh.length
  })
}

/** Tests that are being taken keep the question as it was. */
export async function updateQuestion(testId: number, id: number, input: SkillQuestionInput) {
  await changeBank(testId, undefined, async (existing) => {
    refuse(questionProblem(input))
    const key = questionKey(input.prompt)
    if (existing.some((other) => other.id !== id && questionKey(other.prompt) === key)) {
      refuse('The test has this question already.')
    }
    const question = find(existing, id)
    await question.merge({ prompt: input.prompt, options: input.options }).save()
  })
}

export async function setRetired(testId: number, id: number, retired: boolean) {
  await changeBank(testId, undefined, async (existing) => {
    await find(existing, id)
      .merge({ retiredAt: retired ? DateTime.now() : null })
      .save()
  })
}

function refuse(problem: string | null) {
  if (problem) throw new SkillBankRefused('prompt', problem)
}

function find(questions: SkillTestQuestion[], id: number) {
  const question = questions.find((other) => other.id === id)
  if (!question) throw new SkillBankRefused('prompt', 'This question does not exist.')
  return question
}

/** With the test's row locked, so two imports at once do not double up. */
async function changeBank<T>(
  testId: number,
  client: TransactionClientContract | undefined,
  work: (questions: SkillTestQuestion[], trx: TransactionClientContract) => Promise<T>
): Promise<T> {
  const run = async (trx: TransactionClientContract) => {
    await SkillTest.query({ client: trx }).where('id', testId).forUpdate().firstOrFail()
    return work(await SkillTestQuestion.query({ client: trx }).where('skill_test_id', testId), trx)
  }
  return client ? run(client) : db.transaction(run)
}
