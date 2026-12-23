import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { topicFields } from '#validators/interview'
import {
  CORRECTION_REASON_MAX,
  FORM_TEXT_MAX,
  KIT_QUESTIONS_MAX,
  KIT_QUESTION_MAX,
  KIT_TOPICS,
  LEVEL_KEYS,
  RECOMMENDATION_KEYS,
} from '#domain/interview_kit'

export const interviewKitValidator = vine.compile(
  vine.object({
    topics: vine
      .array(
        vine.object({
          ...topicFields(),
          questions: vine
            .array(vine.string().trim().minLength(1).maxLength(KIT_QUESTION_MAX))
            .maxLength(KIT_QUESTIONS_MAX)
            .optional(),
        })
      )
      .minLength(KIT_TOPICS.min)
      .maxLength(KIT_TOPICS.max),
  })
)

const text = () => vine.string().maxLength(FORM_TEXT_MAX).optional()

/** A draft may have gaps everywhere; what sending needs is said by sendProblem. */
export const interviewFormValidator = vine.compile(
  vine.object({
    base: vine.number().withoutDecimals().range([0, 2_000_000_000]),
    version: vine.number().withoutDecimals().range([1, 2_000_000_000]),
    tab: vine.string().minLength(8).maxLength(40),
    content: vine.object({
      answers: vine
        .array(vine.object({ level: vine.enum(LEVEL_KEYS).optional(), note: text() }))
        .minLength(KIT_TOPICS.min)
        .maxLength(KIT_TOPICS.max),
      recommendation: vine.enum(RECOMMENDATION_KEYS).optional(),
      reason: text(),
    }),
  })
)

export const formCorrectionValidator = vine.compile(
  vine.object({
    /** None is the recommendation. */
    topic: vine
      .number()
      .withoutDecimals()
      .range([0, KIT_TOPICS.max - 1])
      .optional(),
    value: vine.enum([...LEVEL_KEYS, ...RECOMMENDATION_KEYS]),
    reason: vine.string().trim().minLength(3).maxLength(CORRECTION_REASON_MAX),
  })
)
formCorrectionValidator.messagesProvider = new SimpleMessagesProvider({
  'reason.required': 'Say why, so that the others understand it.',
  'value.required': 'Choose what it should say.',
})
