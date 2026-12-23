import vine from '@vinejs/vine'
import {
  INTERVIEW_ANSWER_MAX,
  INTERVIEW_MINUTES,
  INTERVIEW_QUESTIONS,
  INTERVIEW_QUESTION_MAX,
  INTERVIEW_TOPICS,
} from '#domain/interview'

/** A topic, of a guide and of a kit for interviews by people. */
export const topicFields = () => ({
  title: vine.string().trim().minLength(3).maxLength(160),
  lookFor: vine.string().trim().maxLength(500).optional(),
})

/** What every guide has, of an advert or of a general interview. */
export const guideFields = () =>
  vine.object({
    introduction: vine.string().trim().maxLength(2000).optional(),
    topics: vine
      .array(vine.object(topicFields()))
      .minLength(INTERVIEW_TOPICS.min)
      .maxLength(INTERVIEW_TOPICS.max),
    minutes: vine.number().withoutDecimals().range([INTERVIEW_MINUTES.min, INTERVIEW_MINUTES.max]),
    maxQuestions: vine
      .number()
      .withoutDecimals()
      .range([INTERVIEW_QUESTIONS.min, INTERVIEW_QUESTIONS.max]),
  })

export const interviewGuideValidator = vine.compile(
  vine.object({
    enabled: vine.boolean().optional(),
    inviteEveryone: vine.boolean().optional(),
    ...guideFields().getProperties(),
  })
)

/** The answer may be empty: that is how the page says that the time is up. */
export const interviewAnswerValidator = vine.compile(
  vine.object({
    question: vine.number().withoutDecimals().min(0).max(1000),
    body: vine.string().trim().maxLength(INTERVIEW_ANSWER_MAX).optional(),
  })
)

/** The trial run keeps its conversation in the browser and sends all of it. */
export const interviewTrialValidator = vine.compile(
  vine.object({
    exchanges: vine
      .array(
        vine.object({
          topic: vine
            .number()
            .withoutDecimals()
            .range([0, INTERVIEW_TOPICS.max - 1]),
          followUp: vine.boolean(),
          question: vine.string().minLength(1).maxLength(INTERVIEW_QUESTION_MAX),
          answer: vine.string().trim().minLength(1).maxLength(INTERVIEW_ANSWER_MAX),
        })
      )
      .maxLength(INTERVIEW_QUESTIONS.max),
  })
)
