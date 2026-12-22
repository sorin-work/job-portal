import { COUNTRY_CODES } from './countries.js'
import { parsePage } from './paging.js'
import { PROFILE_LIMITS, skillProblem } from './profile.js'
import { tagSlug } from './slug.js'

export type TalentSearch = {
  q: string
  /** As typed; matched by slug. A candidate must have all of them. */
  skills: string[]
  /** At least this many years with each of the skills. */
  years: number | null
  country: string | null
  page: number
}

export const MAX_SEARCH_SKILLS = 10

type Raw = Record<string, unknown>

/** Each skill once, without the ones that cannot be matched. */
export function cleanSkills(values: string[]): string[] {
  const bySlug = new Map<string, string>()
  for (const value of values) {
    const name = value.trim().replace(/\s+/g, ' ').slice(0, PROFILE_LIMITS.skillName).trim()
    if (!name || skillProblem({ name })) continue
    const slug = tagSlug(name)
    if (!bySlug.has(slug)) bySlug.set(slug, name)
  }
  return [...bySlug.values()].slice(0, MAX_SEARCH_SKILLS)
}

/**
 * Reads the filters from a query string. Like the job search, anything
 * unknown or malformed is dropped rather than refused.
 */
export function parseTalentSearch(raw: Raw): TalentSearch {
  const values = Array.isArray(raw.skills) ? raw.skills : [raw.skills]
  const skills = cleanSkills(
    values.flatMap((value) => (typeof value === 'string' ? value.split(',') : []))
  )
  const years = typeof raw.years === 'string' ? Number(raw.years) : Number.NaN
  const country = typeof raw.country === 'string' ? raw.country.trim().toUpperCase() : ''
  return {
    q: typeof raw.q === 'string' ? raw.q.trim().replace(/\s+/g, ' ').slice(0, 200) : '',
    skills,
    // Years belong to a skill; without one there is nothing to count.
    years:
      skills.length && Number.isInteger(years) && years >= 1 && years <= PROFILE_LIMITS.skillYears
        ? years
        : null,
    country: COUNTRY_CODES.includes(country) ? country : null,
    page: parsePage(raw.page),
  }
}

/** The query string for a search, leaving out what is not set. */
export function talentSearchQuery(search: Partial<TalentSearch>): string {
  const params = new URLSearchParams()
  if (search.q) params.set('q', search.q)
  if (search.skills?.length) params.set('skills', search.skills.join(','))
  if (search.skills?.length && search.years) params.set('years', String(search.years))
  if (search.country) params.set('country', search.country)
  if (search.page && search.page > 1) params.set('page', String(search.page))
  return params.toString()
}

export function hasTalentFilters(search: TalentSearch) {
  return Boolean(search.q || search.skills.length || search.country)
}
