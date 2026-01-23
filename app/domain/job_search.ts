import {
  CURRENCIES,
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  SENIORITIES,
  type Currency,
  type EmploymentType,
  type RemotePolicy,
  type Seniority,
} from './job_options.js'

export type JobSearch = {
  q: string
  remote: RemotePolicy[]
  type: EmploymentType[]
  seniority: Seniority[]
  location: string
  tag: string
  salaryMin: number | null
  currency: Currency | null
  sort: 'relevance' | 'newest'
  page: number
}

type Raw = Record<string, unknown>

function list<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  const out = new Set<T>()
  for (const item of values) {
    if (typeof item === 'string' && (allowed as readonly string[]).includes(item)) {
      out.add(item as T)
    }
  }
  return [...out]
}

function text(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : ''
}

/**
 * Reads the filters of the job search from a query string. Anything unknown
 * or malformed is dropped rather than refused, so an old or hand-edited link
 * still shows results.
 */
export function parseJobSearch(raw: Raw): JobSearch {
  const q = text(raw.q, 200)
  const salary = Number(raw.salary_min)
  const currency = text(raw.currency, 3).toUpperCase()
  const page = Number(raw.page)
  const sort = raw.sort === 'newest' || raw.sort === 'relevance' ? raw.sort : null

  return {
    q,
    remote: list(raw.remote, Object.keys(REMOTE_POLICIES) as RemotePolicy[]),
    type: list(raw.type, Object.keys(EMPLOYMENT_TYPES) as EmploymentType[]),
    seniority: list(raw.seniority, Object.keys(SENIORITIES) as Seniority[]),
    location: text(raw.location, 120),
    tag: /^[a-z0-9-]{1,40}$/.test(text(raw.tag, 40)) ? text(raw.tag, 40) : '',
    salaryMin:
      Number.isFinite(salary) && salary > 0 && salary <= 10_000_000 ? Math.floor(salary) : null,
    currency: (CURRENCIES as readonly string[]).includes(currency) ? (currency as Currency) : null,
    // Without words to rank by, relevance means nothing.
    sort: sort ?? (q ? 'relevance' : 'newest'),
    page: Number.isInteger(page) && page > 0 && page <= 1000 ? page : 1,
  }
}

/**
 * The query string for a search, leaving out defaults so links stay short.
 * Used for pagination links and saved searches.
 */
export function jobSearchQuery(search: Partial<JobSearch>): string {
  const params = new URLSearchParams()
  if (search.q) params.set('q', search.q)
  if (search.remote?.length) params.set('remote', search.remote.join(','))
  if (search.type?.length) params.set('type', search.type.join(','))
  if (search.seniority?.length) params.set('seniority', search.seniority.join(','))
  if (search.location) params.set('location', search.location)
  if (search.tag) params.set('tag', search.tag)
  if (search.salaryMin) params.set('salary_min', String(search.salaryMin))
  if (search.salaryMin && search.currency) params.set('currency', search.currency)
  if (search.sort && search.sort !== (search.q ? 'relevance' : 'newest')) {
    params.set('sort', search.sort)
  }
  if (search.page && search.page > 1) params.set('page', String(search.page))
  return params.toString()
}

export function hasFilters(search: JobSearch) {
  return Boolean(
    search.q ||
    search.remote.length ||
    search.type.length ||
    search.seniority.length ||
    search.location ||
    search.tag ||
    search.salaryMin
  )
}
