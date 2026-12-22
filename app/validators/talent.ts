import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { COUNTRY_CODES } from '#domain/countries'
import { CONTACT_LIMITS } from '#domain/contact_requests'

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
    message: vine.string().trim().minLength(20).maxLength(CONTACT_LIMITS.message),
  })
)

export const acceptValidator = vine.compile(
  vine.object({
    phone: vine.boolean().optional(),
    cv: vine.boolean().optional(),
  })
)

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
