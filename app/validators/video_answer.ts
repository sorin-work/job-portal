import vine from '@vinejs/vine'
import {
  VIDEO_QUESTIONS,
  VIDEO_QUESTION_MAX,
  VIDEO_SECONDS,
  VIDEO_TEXT_MAX,
} from '#domain/video_answer'

const position = () =>
  vine
    .number()
    .withoutDecimals()
    .range([0, VIDEO_QUESTIONS.max - 1])

export const videoQuestionsValidator = vine.compile(
  vine.object({
    introduction: vine.string().trim().maxLength(2000).optional(),
    questions: vine
      .array(
        vine.object({
          prompt: vine.string().trim().minLength(5).maxLength(VIDEO_QUESTION_MAX),
          seconds: vine.number().in([...VIDEO_SECONDS]),
        })
      )
      .minLength(VIDEO_QUESTIONS.min)
      .maxLength(VIDEO_QUESTIONS.max),
  })
)

export const writtenAnswerValidator = vine.compile(
  vine.object({
    question: position(),
    body: vine.string().trim().minLength(1).maxLength(VIDEO_TEXT_MAX),
  })
)

/** Too large is said in words by the service. */
export const videoUploadValidator = vine.compile(
  vine.object({
    question: position(),
    size: vine.number().withoutDecimals().min(1).max(Number.MAX_SAFE_INTEGER),
  })
)
