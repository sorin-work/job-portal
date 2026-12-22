import vine from '@vinejs/vine'
import { GENERAL_FIELDS } from '#domain/general_interview'
import { applicationPreferences, preferenceMessages } from '#validators/work_preferences'

/**
 * Answers are checked by checkAnswers against the advert's questions: the
 * form sends them as answers[<question id>], which the body parser may turn
 * into an object or a sparse array.
 */
export const applicationValidator = vine.compile(
  vine.object({
    coverLetter: vine.string().trim().maxLength(5000).optional(),
    useProfileCv: vine.boolean().optional(),
    cv: vine.file({ size: '5mb', extnames: ['pdf'] }).optional(),
    preferences: applicationPreferences().optional(),
    generalInterviews: vine.array(vine.enum(GENERAL_FIELDS)).distinct().optional(),
  })
)
applicationValidator.messagesProvider = preferenceMessages
