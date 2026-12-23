import vine from '@vinejs/vine'
import { MORE_TIME, PERSON_ANSWERS } from '#domain/adjustments'

/** The choice for every time. There is no field for a reason on purpose. */
export const timeChoiceValidator = vine.compile(vine.object({ moreTime: vine.enum(MORE_TIME) }))

export const personAnswerValidator = vine.compile(
  vine.object({ answer: vine.enum(PERSON_ANSWERS) })
)
