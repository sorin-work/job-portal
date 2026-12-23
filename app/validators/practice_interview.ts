import vine from '@vinejs/vine'
import { INTERVIEW_ANSWER_MAX } from '#domain/interview'
import { PRACTICE_FIELDS } from '#domain/practice_interview'

export const practiceStartValidator = vine.compile(
  vine.object({
    field: vine.enum(PRACTICE_FIELDS),
    topic: vine.string().maxLength(160),
  })
)

export const practiceAnswerValidator = vine.compile(
  vine.object({
    // Three questions and answers of full length, sealed.
    seal: vine.string().maxLength(400_000),
    answer: vine.string().trim().minLength(1).maxLength(INTERVIEW_ANSWER_MAX),
    // The clock on the page is through: remarks, but no further question.
    last: vine.boolean().optional(),
  })
)
