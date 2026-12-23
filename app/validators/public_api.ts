import vine from '@vinejs/vine'
import {
  API_SCOPE_KEYS,
  CHOSEN_EVENT_KEYS,
  PAGE_SIZE,
  fromCursor,
  parseId,
} from '#domain/public_api'
import { isCalendarDate } from '#domain/availability'
import { JOB_STATUSES } from '#domain/job_options'
import { STAGES } from '#domain/pipeline'
import { publicUrlProblem } from '#domain/public_address'

/* What programs send. Everything arrives as text in the address. */

const cursor = vine.createRule((value, _, field) => {
  const id = typeof value === 'string' ? fromCursor(value) : null
  if (id === null) field.report('The {{ field }} is not one from an answer', 'cursor', field)
  else field.mutate(id, field)
})

const recordId = vine.createRule((value, _, field) => {
  const id = parseId(value)
  if (id === null) field.report('The {{ field }} must be the id of a record', 'record_id', field)
  else field.mutate(id, field)
})

/** With a time zone, because nobody could tell what is meant without. */
const moment = vine.createRule((value, _, field) => {
  const text = typeof value === 'string' ? value : ''
  const complete = /^20\d\d-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:\d\d)$/.test(text)
  if (!complete || Number.isNaN(Date.parse(text))) {
    field.report(
      'The {{ field }} must be a time such as 2027-01-31T08:00:00Z. A + in an address is written %2B',
      'moment',
      field
    )
  } else field.mutate(new Date(text), field)
})

const paging = {
  limit: vine.number().withoutDecimals().range([1, PAGE_SIZE.max]).optional(),
  cursor: vine.string().use(cursor()).optional(),
  updated_since: vine.string().use(moment()).optional(),
}

export const jobListFields = vine.object({
  ...paging,
  state: vine.enum(JOB_STATUSES).optional(),
})
export const jobListValidator = vine.compile(jobListFields)

export const applicationListFields = vine.object({
  ...paging,
  job_id: vine.string().use(recordId()).optional(),
  stage: vine.enum([...STAGES, 'withdrawn'] as const).optional(),
})
export const applicationListValidator = vine.compile(applicationListFields)

/* What owners enter. */

const endDay = vine.createRule((value, _, field) => {
  const today = new Date().toISOString().slice(0, 10)
  if (!isCalendarDate(value) || value < today) {
    field.report('Choose a day that is not over yet', 'end_day', field)
  }
})

export const apiTokenValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(1).maxLength(80),
    scopes: vine.array(vine.enum(API_SCOPE_KEYS)).minLength(1).distinct(),
    endsOn: vine.string().use(endDay()).optional(),
  })
)

const webhookAddress = vine.createRule((value, _, field) => {
  const text = String(value)
  const problem = URL.canParse(text)
    ? publicUrlProblem(text)
    : 'Enter a full address, such as https://hr.example.com/hooks/job-portal'
  if (problem) field.report(problem, 'webhookAddress', field)
  else {
    // What comes after a # is never sent.
    const url = new URL(text)
    url.hash = ''
    field.mutate(url.href, field)
  }
})

export const webhookValidator = vine.compile(
  vine.object({
    url: vine.string().trim().maxLength(500).use(webhookAddress()),
    // None is fine: it then only hears of applications that have to go.
    events: vine.array(vine.enum(CHOSEN_EVENT_KEYS)).distinct(),
  })
)
