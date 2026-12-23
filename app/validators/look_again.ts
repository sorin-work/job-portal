import vine from '@vinejs/vine'
import { LOOK_AGAIN_TEXT } from '#domain/look_again'

const { reason, answer } = LOOK_AGAIN_TEXT

export const lookAgainValidator = vine.compile(
  vine.object({ reason: vine.string().trim().minLength(reason.min).maxLength(reason.max) })
)

export const lookAgainAnswerValidator = vine.compile(
  vine.object({
    answer: vine.string().trim().minLength(answer.min).maxLength(answer.max),
    changed: vine.boolean(),
    // Whoever answers says that they read the interview themselves.
    read: vine.accepted(),
  })
)
