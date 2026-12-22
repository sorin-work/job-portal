import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'
import type { Infer } from '@vinejs/vine/types'
import {
  HOURS_PER_WEEK,
  MAX_WORK_PERMITS,
  PERMIT_COUNTRIES,
  isCalendarDate,
  isTimeZone,
  type PreferenceAnswers,
} from '#domain/availability'
import {
  CURRENCIES,
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  SALARY_PERIODS,
  keysOf,
} from '#domain/job_options'

const calendarDate = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (!isCalendarDate(value)) field.report('Enter a real date.', 'calendarDate', field)
})

const timeZone = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (!isTimeZone(value)) field.report('Choose a time zone from the list.', 'timeZone', field)
})

/**
 * The fields the profile and the apply form have in common; all optional.
 * A start date in the past is fine: it means right away, and a profile that
 * was filled in last year should not stop an application.
 */
const preferenceFields = () => ({
  availableFrom: vine.string().use(calendarDate()).optional(),
  hoursPerWeek: vine
    .number()
    .withoutDecimals()
    .range([HOURS_PER_WEEK.min, HOURS_PER_WEEK.max])
    .optional(),
  minPay: vine.number().withoutDecimals().range([1, 10_000_000]).optional(),
  minPayCurrency: vine.enum(CURRENCIES).optional().requiredIfExists('minPay'),
  minPayPeriod: vine.enum(keysOf(SALARY_PERIODS)).optional().requiredIfExists('minPay'),
  shareMinPay: vine.boolean().optional(),
  employmentTypes: vine
    .array(vine.enum(keysOf(EMPLOYMENT_TYPES)))
    .distinct()
    .optional(),
  remotePolicies: vine
    .array(vine.enum(keysOf(REMOTE_POLICIES)))
    .distinct()
    .optional(),
  timeZone: vine.string().use(timeZone()).optional(),
  workPermits: vine
    .array(vine.object({ country: vine.enum(PERMIT_COUNTRIES), needed: vine.boolean() }))
    .maxLength(MAX_WORK_PERMITS)
    .distinct('country')
    .optional(),
})

/** The messages name the fields as the form does. */
export const preferenceMessages = new SimpleMessagesProvider(
  { 'workPermits.*.needed.required': 'Choose an answer for each country.' },
  {
    hoursPerWeek: 'hours per week',
    minPay: 'minimum pay',
    minPayCurrency: 'currency',
    minPayPeriod: 'period',
    workPermits: 'work permit',
  }
)

/** For the apply form, below `preferences`. */
export const applicationPreferences = () => vine.object(preferenceFields())

export const workPreferencesValidator = vine.compile(
  vine.object({ ...preferenceFields(), openToWork: vine.boolean().optional() })
)
workPreferencesValidator.messagesProvider = preferenceMessages

export function toAnswers(
  data: Infer<ReturnType<typeof applicationPreferences>>
): PreferenceAnswers {
  return {
    availableFrom: data.availableFrom ?? null,
    hoursPerWeek: data.hoursPerWeek ?? null,
    minPay: data.minPay
      ? { amount: data.minPay, currency: data.minPayCurrency!, period: data.minPayPeriod! }
      : null,
    shareMinPay: data.shareMinPay ?? false,
    employmentTypes: data.employmentTypes ?? [],
    remotePolicies: data.remotePolicies ?? [],
    timeZone: data.timeZone ?? null,
    workPermits: data.workPermits ?? [],
  }
}
