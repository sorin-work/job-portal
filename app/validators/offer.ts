import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { FieldContext, Infer } from '@vinejs/vine/types'
import { isCalendarDate } from '#domain/availability'
import { CURRENCIES, SALARY_PERIODS, keysOf } from '#domain/job_options'
import { OFFER_KINDS, OFFER_LIMITS, parseAmount, placeholderProblem } from '#domain/offer'
import type { OfferDraft } from '#services/offer_service'

const calendarDate = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (!isCalendarDate(value)) field.report('Enter a real date.', 'calendarDate', field)
})

const amount = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  const cents = typeof value === 'string' ? parseAmount(value) : null
  if (!cents || cents > OFFER_LIMITS.payCents) {
    field.report('Enter an amount such as 60000 or 42.50, without separators.', 'amount', field)
  }
})

const halfHours = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (typeof value === 'number' && !Number.isInteger(value * 2)) {
    field.report('Enter whole or half hours.', 'halfHours', field)
  }
})

const placeholders = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  const problem = typeof value === 'string' ? placeholderProblem(value) : null
  if (problem) field.report(problem, 'placeholders', field)
})

const text = () =>
  vine.string().trim().minLength(1).maxLength(OFFER_LIMITS.text).use(placeholders())

const messages = new SimpleMessagesProvider(
  {},
  {
    kind: 'employment',
    hoursPerWeek: 'hours per week',
    startDate: 'first day',
    endDate: 'last day',
    validUntil: 'last day to accept',
    body: 'text',
  }
)

export const offerDraftValidator = vine.compile(
  vine.object({
    role: vine.string().trim().minLength(2).maxLength(140),
    kind: vine.enum(keysOf(OFFER_KINDS)),
    amount: vine.string().use(amount()),
    currency: vine.enum(CURRENCIES),
    period: vine.enum(keysOf(SALARY_PERIODS)),
    hoursPerWeek: vine
      .number()
      .range([OFFER_LIMITS.hours.min, OFFER_LIMITS.hours.max])
      .use(halfHours()),
    startDate: vine.string().use(calendarDate()),
    endDate: vine.string().use(calendarDate()).optional(),
    validUntil: vine.string().use(calendarDate()),
    body: text(),
  })
)
offerDraftValidator.messagesProvider = messages

export function toDraft(data: Infer<typeof offerDraftValidator>): OfferDraft {
  return {
    terms: {
      role: data.role.replace(/\s+/g, ' '),
      kind: data.kind,
      pay: { cents: parseAmount(data.amount)!, currency: data.currency, period: data.period },
      hoursPerWeek: data.hoursPerWeek,
      startDate: data.startDate,
      endDate: data.endDate ?? null,
      validUntil: data.validUntil,
    },
    body: data.body,
  }
}

export const offerTemplateValidator = vine.compile(
  vine.object({ name: vine.string().trim().minLength(2).maxLength(80), body: text() })
)
offerTemplateValidator.messagesProvider = messages

export const acceptOfferValidator = vine.compile(
  vine.object({
    agree: vine.accepted(),
    name: vine.string().trim().minLength(2).maxLength(160),
    hash: vine.string().fixedLength(64),
  })
)
acceptOfferValidator.messagesProvider = new SimpleMessagesProvider({
  'agree.accepted': 'Tick the box if you accept the offer.',
  'name.required': 'Type your full name.',
  'name.minLength': 'Type your full name.',
})

export const declineOfferValidator = vine.compile(
  vine.object({ reason: vine.string().trim().maxLength(OFFER_LIMITS.reason).optional() })
)

export const mockSigningValidator = vine.compile(
  vine.object({ outcome: vine.enum(['sign', 'refuse'] as const) })
)
