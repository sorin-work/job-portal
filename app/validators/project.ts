import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'
import { isCalendarDate } from '#domain/availability'
import { CLIENT_MAX } from '#domain/house'
import { MIN_YEARS } from '#domain/matching'
import { PROJECT_LIMITS } from '#domain/projects'

const calendarDate = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (!isCalendarDate(value)) field.report('Enter a real date.', 'calendarDate', field)
})
const day = () => vine.string().use(calendarDate())
const id = () => vine.number().withoutDecimals().positive().max(2_147_483_647)
const reason = () => vine.string().trim().minLength(3).maxLength(PROJECT_LIMITS.reason)

export const projectValidator = vine.compile(
  vine.object({
    title: vine.string().trim().minLength(3).maxLength(140),
    description: vine.string().trim().minLength(20).maxLength(PROJECT_LIMITS.description),
    // Kept for projects of the house company only.
    client: vine.string().trim().maxLength(CLIENT_MAX).optional(),
    places: vine.number().withoutDecimals().range([1, PROJECT_LIMITS.places]),
    startsOn: day(),
    endsOn: day().optional(),
    // As in the form of an advert: names, and what is asked of each.
    tags: vine
      .array(vine.string().trim().minLength(1).maxLength(40))
      .maxLength(PROJECT_LIMITS.skills)
      .optional(),
    requirements: vine
      .array(
        vine.object({
          tag: vine.string().trim().minLength(1).maxLength(40),
          required: vine.boolean(),
          minYears: vine
            .number()
            .withoutDecimals()
            .range([MIN_YEARS.min, MIN_YEARS.max])
            .optional(),
        })
      )
      .maxLength(PROJECT_LIMITS.skills)
      .optional(),
    adverts: vine.array(id()).distinct().maxLength(PROJECT_LIMITS.adverts).optional(),
  })
)

export const offerValidator = vine.compile(
  vine.object({
    applications: vine.array(id()).distinct().maxLength(PROJECT_LIMITS.selection).optional(),
    contacts: vine.array(id()).distinct().maxLength(PROJECT_LIMITS.selection).optional(),
    answerBy: day(),
    startsOn: day().optional(),
    moreThanOpen: vine.boolean().optional(),
  })
)

export const nextValidator = vine.compile(
  vine.object({
    people: vine.array(id()).distinct().minLength(1).maxLength(PROJECT_LIMITS.selection),
    answerBy: day(),
    startsOn: day().optional(),
  })
)

export const takeOutValidator = vine.compile(
  vine.object({
    people: vine.array(id()).distinct().minLength(1).maxLength(PROJECT_LIMITS.selection),
    reason: reason(),
  })
)

export const positionValidator = vine.compile(
  vine.object({
    position: vine.number().withoutDecimals().positive().max(10_000),
    reason: reason(),
  })
)

const messages = new SimpleMessagesProvider(
  {
    'reason.required': 'Write the reason.',
    'reason.minLength': 'Write the reason.',
    'answerBy.required': 'Choose the last day to answer.',
    'people.required': 'Choose somebody first.',
  },
  { startsOn: 'first day', endsOn: 'last day', answerBy: 'last day to answer' }
)
projectValidator.messagesProvider = messages
offerValidator.messagesProvider = messages
nextValidator.messagesProvider = messages
takeOutValidator.messagesProvider = messages
positionValidator.messagesProvider = messages
