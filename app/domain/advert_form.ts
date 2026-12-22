import { DRAFT_LIMITS, type AdvertDraft, type DraftQuestion } from './advert_draft.js'
import { CURRENCIES, EMPLOYMENT_TYPES, REMOTE_POLICIES, SENIORITIES } from './job_options.js'
import { formatSalary } from './salary.js'

/**
 * The advert form as the browser holds it, and how a draft gets into it.
 * Text somebody wrote is only replaced when they say so.
 */
export type AdvertForm = {
  title: string
  description: string
  location: string
  remotePolicy: string
  employmentType: string
  seniority: string
  salaryMin: string
  salaryMax: string
  salaryCurrency: string
  salaryPeriod: string
  tags: string
  questions: Array<DraftQuestion & { id?: number }>
}

export const DRAFT_FIELDS = {
  title: 'Job title',
  description: 'Description',
  tags: 'Tags',
  location: 'Location',
  remotePolicy: 'Remote',
  employmentType: 'Employment',
  seniority: 'Seniority',
  salary: 'Salary',
  questions: 'Screening questions',
} as const
export type DraftField = keyof typeof DRAFT_FIELDS

export type DraftOffer = {
  field: DraftField
  suggested: string
  /** What the form has there now, or null when nobody filled it in yet. */
  current: string | null
  /** Tags and questions are added to what is there, the rest is replaced. */
  adds: boolean
}

const QUESTIONS_MAX = 10

export function splitTags(tags: string) {
  return tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
}

function newTags(form: AdvertForm, draft: AdvertDraft) {
  const present = splitTags(form.tags)
  const known = new Set(present.map((tag) => tag.toLowerCase()))
  return draft.tags
    .filter((tag) => !known.has(tag.toLowerCase()))
    .slice(0, Math.max(0, DRAFT_LIMITS.tags - present.length))
}

function newQuestions(form: AdvertForm, draft: AdvertDraft) {
  const known = new Set(form.questions.map((question) => question.prompt.trim().toLowerCase()))
  return draft.questions
    .filter((question) => !known.has(question.prompt.toLowerCase()))
    .slice(0, Math.max(0, QUESTIONS_MAX - form.questions.length))
}

function salaryIn(form: AdvertForm) {
  const amount = (value: string) => (value === '' ? null : Number(value))
  return formatSalary({
    min: amount(form.salaryMin),
    max: amount(form.salaryMax),
    // An advert saved without a salary has none; its select shows the first.
    currency: form.salaryCurrency || CURRENCIES[0],
    period: form.salaryPeriod as 'year' | 'month' | 'hour',
  })
}

/**
 * What a draft would change in the form. `blank` is the form as a new
 * advert starts, whose preselected options nobody chose; leave it out for
 * an advert that is saved already.
 */
export function offersFrom(form: AdvertForm, draft: AdvertDraft, blank?: AdvertForm): DraftOffer[] {
  const offers: DraftOffer[] = []
  const offer = (field: DraftField, suggested: string | null, current: string, adds = false) => {
    if (suggested && suggested !== current) {
      offers.push({ field, suggested, current: current || null, adds })
    }
  }
  const text = (field: 'title' | 'description' | 'location') =>
    offer(field, draft[field], form[field].trim())
  const option = (
    field: 'remotePolicy' | 'employmentType' | 'seniority',
    labels: Record<string, string>
  ) => {
    const value = draft[field]
    if (!value || value === form[field]) return
    offer(field, labels[value], form[field] === blank?.[field] ? '' : labels[form[field]])
  }

  text('title')
  text('description')
  offer('tags', newTags(form, draft).join(', '), form.tags.trim(), true)
  text('location')
  option('remotePolicy', REMOTE_POLICIES)
  option('employmentType', EMPLOYMENT_TYPES)
  option('seniority', SENIORITIES)
  offer('salary', draft.salary && formatSalary(draft.salary), salaryIn(form) ?? '')
  offer(
    'questions',
    newQuestions(form, draft)
      .map((question) => question.prompt)
      .join('\n'),
    form.questions
      .map((question) => question.prompt)
      .filter(Boolean)
      .join('\n'),
    true
  )
  return offers
}

/** The form with the chosen parts of a draft in it. */
export function takeDraft<Form extends AdvertForm>(
  form: Form,
  draft: AdvertDraft,
  fields: DraftField[]
): Form {
  const next: Form = { ...form }
  for (const field of fields) {
    if (field === 'tags') {
      next.tags = [...splitTags(form.tags), ...newTags(form, draft)].join(', ')
    } else if (field === 'questions') {
      next.questions = [
        ...form.questions.filter((question) => question.id || question.prompt.trim()),
        ...newQuestions(form, draft),
      ]
    } else if (field === 'salary') {
      if (!draft.salary) continue
      next.salaryMin = draft.salary.min?.toString() ?? ''
      next.salaryMax = draft.salary.max?.toString() ?? ''
      next.salaryCurrency = draft.salary.currency
      next.salaryPeriod = draft.salary.period
    } else {
      const value = draft[field]
      if (value) next[field] = value
    }
  }
  return next
}
