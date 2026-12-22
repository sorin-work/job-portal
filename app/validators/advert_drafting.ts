import vine from '@vinejs/vine'
import { NOTES_LENGTH } from '#domain/advert_draft'

export const draftNotesValidator = vine.compile(
  vine.object({
    notes: vine.string().trim().minLength(NOTES_LENGTH.min).maxLength(NOTES_LENGTH.max),
  })
)

/** The advert as it is in the form, saved or not. */
export const checkAdvertValidator = vine.compile(
  vine.object({
    title: vine.string().trim().maxLength(140).optional(),
    description: vine.string().trim().minLength(30).maxLength(20_000),
    questions: vine.array(vine.string().trim().maxLength(300)).maxLength(10).optional(),
  })
)
