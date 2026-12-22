import vine from '@vinejs/vine'
import { CLIENT_MAX } from '#domain/house'
import { MIN_YEARS } from '#domain/matching'
import {
  ADVERT_DAYS,
  CURRENCIES,
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  SALARY_PERIODS,
  SENIORITIES,
  keysOf,
} from '#domain/job_options'

const salary = vine.number().withoutDecimals().min(0).max(10_000_000).optional()

export const jobValidator = vine.compile(
  vine.object({
    title: vine.string().trim().minLength(3).maxLength(140),
    description: vine.string().trim().minLength(30).maxLength(20_000),
    location: vine.string().trim().maxLength(120).optional(),
    remotePolicy: vine.enum(keysOf(REMOTE_POLICIES)),
    employmentType: vine.enum(keysOf(EMPLOYMENT_TYPES)),
    seniority: vine.enum(keysOf(SENIORITIES)),
    salaryMin: salary,
    salaryMax: salary.clone(),
    salaryCurrency: vine
      .enum(CURRENCIES)
      .optional()
      .requiredIfAnyExists(['salaryMin', 'salaryMax']),
    salaryPeriod: vine.enum(keysOf(SALARY_PERIODS)).optional(),
    advertDays: vine
      .number()
      .withoutDecimals()
      .range([ADVERT_DAYS.min, ADVERT_DAYS.max])
      .optional(),
    asksIdentity: vine.boolean().optional(),
    // Kept for adverts of the house company only.
    client: vine.string().trim().maxLength(CLIENT_MAX).optional(),
    tags: vine.array(vine.string().trim().minLength(1).maxLength(40)).maxLength(8).optional(),
    // What the advert asks of its tags, by the tag's name. Left out, the
    // tags keep what they had.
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
      .maxLength(8)
      .optional(),
    questions: vine
      .array(
        vine.object({
          id: vine.number().withoutDecimals().positive().optional(),
          prompt: vine.string().trim().minLength(3).maxLength(300),
          kind: vine.enum(['text', 'yes_no'] as const),
          required: vine.boolean(),
        })
      )
      .maxLength(10)
      .optional(),
  })
)
