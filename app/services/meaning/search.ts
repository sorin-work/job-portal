import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type Company from '#models/company'
import Job from '#models/job'
import type MeaningSpace from '#models/meaning_space'
import type TalentProfile from '#models/talent_profile'
import { closeness, wantsExactWords } from '#domain/meaning'
import { searchText } from '#domain/meaning_text'
import { embedTexts } from '#services/llm/embeddings'
import { LlmFailed, llmBlock } from '#services/llm/index'
import { modelOf, spaceInUse } from '#services/meaning/spaces'
import { meaningSearches } from '#start/limits/semantic_matching'

/**
 * What reads the vectors. Every comparison goes over all rows of one space that
 * the other conditions leave, without an index: exact, and fast enough for tens
 * of thousands (docs/semantic-matching.md has the numbers). So the rules about
 * who may see whom are part of the same query, and a limit comes last.
 */

/**
 * How alike a stored vector is to another one, in SQL. Vectors of different
 * lengths are an error for pgvector, and PostgreSQL may look at conditions in
 * any order; inside a CASE the space is checked first.
 */
const alike = (vectors: string, sameSpace: string, other: string) =>
  `CASE WHEN ${vectors}.state = 'ready' AND ${sameSpace} THEN 1 - (${vectors}.embedding::vector <=> ${other}) END`

/** An advert next to a profile, for a query that has joined both. */
const ADVERT_TO_PROFILE = alike(
  'jv',
  "pv.state = 'ready' AND jv.space_id = pv.space_id",
  'pv.embedding::vector'
)

/** Adverts without a shared skill that are shown at most, on one page. */
const MOST_ADVERTS = 20
/** The same for people on the shortlist of an advert. */
export const MOST_PEOPLE = 50

/**
 * How close open adverts are to a candidate: those of a list, and the closest
 * that share no skill with the profile. Null when nothing is matched by meaning
 * or this candidate has no vector, for example because they did not agree.
 */
export async function advertsByMeaning(
  userId: number,
  given: { jobIds: number[]; skillSlugs: string[] }
) {
  const space = await spaceInUse()
  if (!space) return null
  const own = await db
    .from('profile_vectors')
    .where({ space_id: space.id, user_id: userId, state: 'ready' })
    .first()
  if (!own) return null

  const joined = (query: ModelQueryBuilderContract<typeof Job>) =>
    query
      .joinRaw(
        `join profile_vectors as pv on pv.user_id = ? and pv.space_id = ?
         join job_vectors as jv on jv.space_id = pv.space_id and jv.job_id = jobs.id`,
        [userId, space.id]
      )
      .select(db.raw(`${ADVERT_TO_PROFILE} as similarity`))

  const compared = await joined(Job.query()).whereIn('jobs.id', given.jobIds).select('jobs.id')
  const scale = space.profileScale
  const others = await joined(Job.query())
    .withScopes((scopes) => scopes.listed())
    .whereNotExists((applied) =>
      applied
        .from('applications')
        .whereColumn('applications.job_id', 'jobs.id')
        .where('applications.candidate_id', userId)
    )
    // Those are compared by their skills, whether they made the list or not.
    .whereNotExists((shared) =>
      shared
        .from('job_tags')
        .join('tags', 'tags.id', 'job_tags.tag_id')
        .whereColumn('job_tags.job_id', 'jobs.id')
        .whereRaw('tags.slug = any(?)', [given.skillSlugs])
    )
    .whereRaw(`${ADVERT_TO_PROFILE} >= ?`, [scale.floor])
    .select('jobs.*')
    .orderBy('similarity', 'desc')
    .orderBy('jobs.id', 'desc')
    .limit(MOST_ADVERTS)
    .preload('company')
    .preload('tags')

  const near = (job: Job) => closeness(job.$extras.similarity, scale)
  return {
    /** Of the given adverts, by id. Null for one that is not close. */
    compared: new Map(compared.map((job) => [job.id, near(job)])),
    others: others.map((job) => ({ job, closeness: near(job) })),
  }
}

/**
 * Narrows people from the pool to those who are close to an advert, the closest
 * first. `query` starts at visibleTo() and leaves out who has a skill in common.
 */
export async function closeToAdvert(
  query: ModelQueryBuilderContract<typeof TalentProfile>,
  jobId: number
): Promise<TalentProfile[]> {
  const space = await spaceInUse()
  if (!space) return []
  return query
    .joinRaw(
      `join job_vectors as jv on jv.job_id = ? and jv.space_id = ?
       join profile_vectors as pv on pv.space_id = jv.space_id and pv.user_id = talent_profiles.user_id`,
      [jobId, space.id]
    )
    .whereRaw(`${ADVERT_TO_PROFILE} >= ?`, [space.profileScale.floor])
    .select('talent_profiles.*')
    .orderByRaw(`${ADVERT_TO_PROFILE} desc`)
    .orderBy('talent_profiles.user_id', 'desc')
    .limit(MOST_PEOPLE)
}

export type SearchMeaning = { space: MeaningSpace; vector: string }
/** `off`: nobody expects it. `failed`: it is there, and cannot be used right now. */
export type SearchMeaningState = 'off' | 'failed' | 'used'

/** Somebody waits for the page, and it is good enough without this. */
const SEARCH_TIMEOUT_SECONDS = 5
/** After a failure, so that not every search waits for the same thing. */
const PAUSE_MS = 60_000
const pausedUntil = new Map<number, number>()

/** Vectors of the last searches: the second page asks for the same one. */
const KEPT_SEARCHES = 200
const kept = new Map<string, string>()

/**
 * The vector of what a company typed into the search of the pool. It is the
 * only thing that is sent while somebody waits, so there is a short limit of
 * time, and without an answer the search goes by words alone.
 */
export async function meaningOfSearch(
  company: Company,
  query: string
): Promise<{ state: SearchMeaningState; meaning: SearchMeaning | null }> {
  const off = { state: 'off', meaning: null } as const
  const failed = { state: 'failed', meaning: null } as const
  const text = wantsExactWords(query) ? '' : searchText(query)
  if (!text) return off
  const space = await spaceInUse()
  if (!space) return off
  // Words like "the" alone are ignored, and mean nothing here either.
  const { rows } = await db.rawQuery(
    "SELECT numnode(websearch_to_tsquery('english', ?)) AS nodes",
    [text]
  )
  if (rows[0].nodes === 0) return off

  const key = `${space.id} ${text}`
  const known = kept.get(key)
  if (known) return { state: 'used', meaning: { space, vector: known } }

  // Not there while an edited connection is computed again, nor without budget.
  const target = await modelOf(space)
  const context = { companyId: company.id }
  if (!target || (await llmBlock('embedding', context))) return failed
  if ((pausedUntil.get(space.id) ?? 0) > Date.now()) return failed

  try {
    const hurried = {
      ...target,
      timeoutSeconds: Math.min(target.timeoutSeconds, SEARCH_TIMEOUT_SECONDS),
    }
    const answer = await meaningSearches().attempt(`meaning_search:${company.id}`, () =>
      embedTexts(hurried, [text], { context, tries: 1 })
    )
    if (!answer || answer[0].length !== space.dimensions) return failed
    const vector = JSON.stringify(answer[0])
    kept.set(key, vector)
    if (kept.size > KEPT_SEARCHES) kept.delete(kept.keys().next().value!)
    return { state: 'used', meaning: { space, vector } }
  } catch (error) {
    if (!(error instanceof LlmFailed)) throw error
    logger.warn({ reason: error.reason }, 'talent search went on without meaning')
    pausedUntil.set(space.id, Date.now() + PAUSE_MS)
    return failed
  }
}

/** How close somebody from the pool is to a search, for a query with `joinSearch`. */
export function closeToSearch({ space, vector }: SearchMeaning) {
  return {
    sql: `${alike('pv', 'pv.space_id = ?', '?::vector')}`,
    bindings: [space.id, vector],
    floor: space.searchScale.floor,
  }
}

export function joinSearch(
  query: ModelQueryBuilderContract<typeof TalentProfile>,
  { space }: SearchMeaning
) {
  query.joinRaw(
    'left join profile_vectors as pv on pv.user_id = talent_profiles.user_id and pv.space_id = ?',
    [space.id]
  )
}
