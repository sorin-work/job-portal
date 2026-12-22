import vine from '@vinejs/vine'
import {
  SKILL_QUESTION_LIMITS,
  SKILL_TEST_MINUTES,
  SKILL_TEST_PASS_PERCENT,
  SKILL_TEST_QUESTIONS,
} from '#domain/skill_tests'
import { PROFILE_LIMITS } from '#domain/profile'

const between = ({ min, max }: { min: number; max: number }) =>
  vine.number().withoutDecimals().range([min, max])

export const skillTestValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(PROFILE_LIMITS.skillName),
    enabled: vine.boolean().optional(),
    questionCount: between(SKILL_TEST_QUESTIONS),
    minutes: between(SKILL_TEST_MINUTES),
    passPercent: between(SKILL_TEST_PASS_PERCENT),
  })
)

/** The rest is in questionProblem, which the import uses too. */
export const skillQuestionValidator = vine.compile(
  vine.object({
    prompt: vine.string().trim().maxLength(SKILL_QUESTION_LIMITS.prompt),
    options: vine
      .array(
        vine.object({
          text: vine.string().trim().maxLength(SKILL_QUESTION_LIMITS.option),
          right: vine.boolean(),
        })
      )
      .maxLength(SKILL_QUESTION_LIMITS.options.max),
  })
)

export const skillAnswersValidator = vine.compile(
  vine.object({
    answers: vine
      .array(
        vine.object({
          question: vine
            .number()
            .withoutDecimals()
            .range([0, SKILL_TEST_QUESTIONS.max - 1]),
          choices: vine
            .array(
              vine
                .number()
                .withoutDecimals()
                .range([0, SKILL_QUESTION_LIMITS.options.max - 1])
            )
            .maxLength(SKILL_QUESTION_LIMITS.options.max),
        })
      )
      .maxLength(SKILL_TEST_QUESTIONS.max),
  })
)

export const showTestValidator = vine.compile(vine.object({ shown: vine.boolean() }))
