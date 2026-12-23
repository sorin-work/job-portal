import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'
import { isCalendarDate, isTimeZone } from '#domain/availability'
import { REASON_MAX, TITLE_MAX, WEEKLY_LIMIT } from '#domain/engagements'
import { parseHours, parseRate } from '#domain/hourly_pay'
import { CURRENCIES } from '#domain/job_options'

/**
 * Amounts and hours stay text here, so that no fraction is ever a number; the
 * controllers read them with the same functions these rules use.
 */
const day = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (!isCalendarDate(value)) field.report('Enter a real date.', 'day', field)
})

const rate = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (typeof value !== 'string' || parseRate(value) === null) {
    field.report('Enter an amount like 42.50, up to 10,000.', 'rate', field)
  }
})

export function parseWeeklyLimit(typed: string): number | null {
  const minutes = parseHours(typed, WEEKLY_LIMIT.max * 60)
  return minutes && minutes >= WEEKLY_LIMIT.min * 60 ? minutes : null
}

const weeklyLimit = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (typeof value !== 'string' || parseWeeklyLimit(value) === null) {
    field.report(
      `Enter hours like 20 or 37.5, from ${WEEKLY_LIMIT.min} to ${WEEKLY_LIMIT.max}.`,
      'weeklyLimit',
      field
    )
  }
})

const timeZone = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (!isTimeZone(value)) field.report('Choose a time zone from the list.', 'timeZone', field)
})

const messages = new SimpleMessagesProvider(
  { 'reason.required': 'Write what is wrong, so that it can be put right.' },
  { startsOn: 'day', endsOn: 'last day', weeklyHours: 'hours per week' }
)

const terms = {
  title: vine.string().trim().minLength(2).maxLength(TITLE_MAX),
  weeklyHours: vine.string().use(weeklyLimit()),
  endsOn: vine.string().use(day()).optional(),
}

export const startEngagementValidator = vine.compile(
  vine.object({
    ...terms,
    applicationId: vine.number().withoutDecimals().positive(),
    currency: vine.enum(CURRENCIES),
    rate: vine.string().use(rate()),
    startsOn: vine.string().use(day()),
  })
)

export const updateEngagementValidator = vine.compile(vine.object(terms))

export const rateValidator = vine.compile(
  vine.object({ rate: vine.string().use(rate()), startsOn: vine.string().use(day()) })
)

export const engagementTimeZoneValidator = vine.compile(
  vine.object({ timeZone: vine.string().use(timeZone()) })
)

/** The times themselves are read by readWeek, which knows the week. */
const days = () =>
  vine
    .array(
      vine.object({
        day: vine.string().use(day()),
        time: vine.string().maxLength(20).optional(),
        note: vine.string().maxLength(5000).optional(),
      })
    )
    .maxLength(7)

export const weekValidator = vine.compile(
  vine.object({ days: days(), submit: vine.boolean().optional() })
)

export const correctionValidator = vine.compile(
  vine.object({
    days: days(),
    reason: vine.string().trim().minLength(3).maxLength(REASON_MAX),
    submit: vine.boolean().optional(),
  })
)

export const approveValidator = vine.compile(
  vine.object({
    version: vine.number().withoutDecimals(),
    acceptOverLimit: vine.boolean().optional(),
  })
)

export const sendBackValidator = vine.compile(
  vine.object({
    version: vine.number().withoutDecimals(),
    reason: vine.string().trim().minLength(3).maxLength(REASON_MAX),
  })
)

export const askCorrectionValidator = vine.compile(
  vine.object({ reason: vine.string().trim().minLength(3).maxLength(REASON_MAX) })
)

for (const validator of [
  startEngagementValidator,
  updateEngagementValidator,
  rateValidator,
  correctionValidator,
  sendBackValidator,
  askCorrectionValidator,
]) {
  validator.messagesProvider = messages
}
