import vine from '@vinejs/vine'
import {
  CODE_LANGUAGE_KEYS,
  CODE_MAX,
  EXERCISE_MINUTES,
  EXERCISE_TEXT_MAX,
  HIDDEN_TESTS_MAX,
  TEST_NAME_MAX,
  TEST_TEXT_MAX,
  VISIBLE_TESTS,
} from '#domain/coding'

const code = () => vine.string().maxLength(CODE_MAX).optional()

// Nothing here is trimmed: white space can be what a test is about. An empty
// text arrives as null, which is a fine input and a fine output.
const tests = () =>
  vine.array(
    vine.object({
      name: vine.string().trim().maxLength(TEST_NAME_MAX).optional(),
      input: vine.string().maxLength(TEST_TEXT_MAX).optional(),
      expected: vine.string().maxLength(TEST_TEXT_MAX).optional(),
    })
  )

export const codingExerciseValidator = vine.compile(
  vine.object({
    enabled: vine.boolean().optional(),
    text: vine.string().trim().minLength(20).maxLength(EXERCISE_TEXT_MAX),
    languages: vine.array(vine.enum(CODE_LANGUAGE_KEYS)).minLength(1).distinct(),
    starters: vine.object({ javascript: code(), typescript: code(), python: code() }).optional(),
    visibleTests: tests().minLength(VISIBLE_TESTS.min).maxLength(VISIBLE_TESTS.max),
    hiddenTests: tests().maxLength(HIDDEN_TESTS_MAX).optional(),
    minutes: vine.number().withoutDecimals().range([EXERCISE_MINUTES.min, EXERCISE_MINUTES.max]),
  })
)

export const submittedCodeValidator = vine.compile(
  vine.object({
    language: vine.enum(CODE_LANGUAGE_KEYS),
    code: vine.string().maxLength(CODE_MAX).optional(),
  })
)
