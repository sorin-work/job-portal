import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { COUNTRY_CODES } from '#domain/countries'
import { CONTACT_LIMITS, REQUEST_KINDS } from '#domain/contact_requests'
import { applicationPreferences, preferenceMessages } from '#validators/work_preferences'

export const talentSettingsValidator = vine.compile(
  vine.object({
    country: vine.enum(COUNTRY_CODES).optional(),
    showEmployers: vine.boolean(),
    showInterviews: vine.boolean().optional(),
  })
)

export const switchOnValidator = vine.compile(vine.object({ confirm: vine.accepted() }))

export const companyChoiceValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(120),
    hidden: vine.boolean(),
  })
)

export const askValidator = vine.compile(
  vine.object({
    jobId: vine.number().withoutDecimals().positive(),
    kind: vine.enum(REQUEST_KINDS).optional(),
    message: vine.string().trim().minLength(20).maxLength(CONTACT_LIMITS.message),
  })
)

/**
 * The last two are for invitations. Answers to the advert's questions are
 * checked by checkAnswers, as when applying.
 */
export const acceptValidator = vine.compile(
  vine.object({
    phone: vine.boolean().optional(),
    cv: vine.boolean().optional(),
    coverLetter: vine.string().trim().maxLength(5000).optional(),
    preferences: applicationPreferences().optional(),
  })
)

acceptValidator.messagesProvider = preferenceMessages
switchOnValidator.messagesProvider = new SimpleMessagesProvider({
  'confirm.accepted': 'Read the preview and tick the box first.',
  'confirm.required': 'Read the preview and tick the box first.',
})
companyChoiceValidator.messagesProvider = new SimpleMessagesProvider({
  'name.required': 'Write the name of the company.',
})
askValidator.messagesProvider = new SimpleMessagesProvider({
  'jobId.required': 'Choose one of your open adverts.',
  'message.required': 'Write what you would like to talk about.',
  'message.minLength': 'Write at least {{ min }} characters, so they know what it is about.',
  'message.maxLength': 'Keep the message under {{ max }} characters.',
})
