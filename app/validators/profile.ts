import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { PROFILE_LIMITS } from '#domain/profile'

export const profileValidator = vine.compile(
  vine.object({
    fullName: vine.string().trim().minLength(2).maxLength(120),
    headline: vine.string().trim().maxLength(140).optional(),
    location: vine.string().trim().maxLength(120).optional(),
    phone: vine
      .string()
      .trim()
      .maxLength(40)
      .regex(/^[0-9+()\-.\s]*$/)
      .optional(),
    summary: vine.string().trim().maxLength(5000).optional(),
  })
)

export const cvValidator = vine.compile(
  vine.object({
    cv: vine.file({ size: '5mb', extnames: ['pdf'] }),
  })
)

const shortText = vine.string().trim().maxLength(PROFILE_LIMITS.shortText)
const year = vine.number().withoutDecimals().optional()

const levelAndYears = {
  level: vine.number().withoutDecimals().range([1, 4]).optional(),
  years: vine.number().withoutDecimals().range([0, PROFILE_LIMITS.skillYears]).optional(),
}

// Dates, years and duplicates are checked in app/services/profile_service.ts,
// which the CV import goes through as well.
export const skillValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(PROFILE_LIMITS.skillName),
    ...levelAndYears,
  })
)

/** For a skill whose name an advert gives. */
export const askedSkillValidator = vine.compile(vine.object(levelAndYears))

export const experienceValidator = vine.compile(
  vine.object({
    title: shortText.clone().minLength(1),
    company: shortText.clone().minLength(1),
    location: shortText.clone().optional(),
    startMonth: vine.string().trim(),
    endMonth: vine.string().trim().optional(),
    description: vine.string().trim().maxLength(PROFILE_LIMITS.description).optional(),
  })
)

export const educationValidator = vine.compile(
  vine.object({
    school: vine.string().trim().minLength(1).maxLength(PROFILE_LIMITS.school),
    degree: shortText.clone().optional(),
    field: shortText.clone().optional(),
    startYear: year.clone(),
    endYear: year.clone(),
  })
)

const messages = {
  'required': 'Fill in the {{ field }}.',
  'maxLength': 'Keep the {{ field }} under {{ max }} characters.',
  'number': 'Write the {{ field }} as a number.',
  'withoutDecimals': 'Write the {{ field }} as a whole number.',
  'range': 'The {{ field }} must be between {{ min }} and {{ max }}.',
  'startMonth.required': 'Give the month and the year you started.',
}
skillValidator.messagesProvider = new SimpleMessagesProvider(messages, { name: 'skill' })
askedSkillValidator.messagesProvider = new SimpleMessagesProvider(messages)
experienceValidator.messagesProvider = new SimpleMessagesProvider(messages, { title: 'job title' })
educationValidator.messagesProvider = new SimpleMessagesProvider(messages, {
  field: 'field of study',
  startYear: 'first year',
  endYear: 'last year',
})
