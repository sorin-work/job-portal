import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import Job from '#models/job'
import type { JobSearch } from '#domain/job_search'

export const PER_PAGE = 20

export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

/**
 * Applies the filters of a search to a query over listed adverts. Words go
 * through Postgres full-text search (websearch syntax: quotes for phrases,
 * "-word" to leave a word out). The salary filter compares yearly salaries
 * in one currency; adverts paid by the hour or month are left out of it.
 */
export function applyJobSearch(
  query: ModelQueryBuilderContract<typeof Job>,
  search: Omit<JobSearch, 'page'>
) {
  query.withScopes((scopes) => scopes.listed())

  // "the" or "and" alone make an empty query, which matches nothing.
  // numnode() tells, and then the words are ignored instead.
  if (search.q) {
    query.whereRaw(
      "(numnode(websearch_to_tsquery('english', ?)) = 0 OR jobs.search_vector @@ websearch_to_tsquery('english', ?))",
      [search.q, search.q]
    )
  }
  if (search.remote.length) query.whereIn('jobs.remote_policy', search.remote)
  if (search.type.length) query.whereIn('jobs.employment_type', search.type)
  if (search.seniority.length) query.whereIn('jobs.seniority', search.seniority)
  if (search.location) {
    query.whereRaw("jobs.location ILIKE ? ESCAPE '\\'", [`%${escapeLike(search.location)}%`])
  }
  if (search.tag) {
    query.whereExists((sub) => {
      sub
        .from('job_tags')
        .join('tags', 'tags.id', 'job_tags.tag_id')
        .whereColumn('job_tags.job_id', 'jobs.id')
        .where('tags.slug', search.tag)
    })
  }
  if (search.salaryMin) {
    query
      .where('jobs.salary_currency', search.currency ?? 'EUR')
      .where('jobs.salary_period', 'year')
      .whereRaw('coalesce(jobs.salary_max, jobs.salary_min) >= ?', [search.salaryMin])
  }

  if (search.q && search.sort === 'relevance') {
    query.orderByRaw("ts_rank(jobs.search_vector, websearch_to_tsquery('english', ?)) desc", [
      search.q,
    ])
  }
  query.orderBy('jobs.published_at', 'desc').orderBy('jobs.id', 'desc')
  return query
}

export async function searchJobs(search: JobSearch) {
  const query = applyJobSearch(Job.query(), search).preload('company').preload('tags')
  return query.paginate(search.page, PER_PAGE)
}
