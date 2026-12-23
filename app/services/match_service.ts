import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import Application from '#models/application'
import CandidateProfile from '#models/candidate_profile'
import Job from '#models/job'
import type Tag from '#models/tag'
import { rankForCandidate } from '#domain/meaning'
import { matchScore, rankByMatch, type Match, type MatchProfile } from '#domain/matching'
import { advertsByMeaning } from '#services/meaning/search'
import { loadStructuredProfile } from '#services/profile_service'
import { readSnapshot } from '#domain/profile'
import { tagSlug } from '#domain/slug'

/**
 * Scores are worked out when a page asks for them and stored nowhere, so
 * they cannot be out of date after an advert or a profile changes, and there
 * is nothing to delete with an account.
 */

/** Of the open adverts that share the most skills, how many are compared. */
const COMPARED_JOBS = 500
export const JOBS_FOR_YOU = 20

/**
 * What an application says about the fit: the copy of the profile it was
 * sent with, counted to the day of applying. Never today's profile, which
 * the company has not been given.
 */
export function matchApplication(
  job: Job,
  application: Pick<Application, 'profileSnapshot' | 'createdAt'>
): Match {
  return matchScore(
    job,
    readSnapshot(application.profileSnapshot),
    application.createdAt.toJSDate()
  )
}

/** How a candidate fits an advert today. For that candidate's eyes only. */
export async function matchCandidate(job: Job, userId: number): Promise<Match> {
  const [match] = await matchCandidateWithAll([job], userId)
  return match
}

/** The same for several adverts, in their order. The profile is read once. */
export async function matchCandidateWithAll(jobs: Job[], userId: number): Promise<Match[]> {
  const profile = await loadMatchProfile(userId)
  const now = new Date()
  return jobs.map((job) => matchScore(job, profile, now))
}

/**
 * One page of the applicants a query finds, best match first, then those
 * without enough information. All of them are compared in memory: the rule
 * has one home, in the domain. Five thousand applicants take
 * about half a second; see docs/matching.md for what to do beyond that.
 */
export async function pageByMatch(
  job: Job,
  query: ModelQueryBuilderContract<typeof Application>,
  page: number,
  perPage: number
) {
  if (!job.$preloaded.tags) await job.load('tags')
  const rows = await query.clone().select('id', 'created_at', 'profile_snapshot')
  const { known, unknown } = rankByMatch(
    rows.map((row) => ({ item: row.id, match: matchApplication(job, row) }))
  )
  const shown = [...known, ...unknown].slice((page - 1) * perPage, page * perPage)
  const ids = shown.map((entry) => entry.item)
  const applications = await Application.query().whereIn('id', ids).preload('ratings')
  const byId = new Map(applications.map((application) => [application.id, application]))

  return {
    total: rows.length,
    currentPage: page,
    lastPage: Math.max(1, Math.ceil(rows.length / perPage)),
    all: () => ids.flatMap((id) => byId.get(id) ?? []),
    matches: new Map(shown.map((entry) => [entry.item, entry.match])),
    ranking: {
      known: known.length,
      unknown: unknown.length,
      /** Where those without a score begin. */
      unknownPage: Math.floor(known.length / perPage) + 1,
      advertHasSkills: job.tags.length > 0,
    },
  }
}

/**
 * The open adverts that fit a candidate best, among those that ask for at
 * least one of their skills. Adverts they applied to are left out, withdrawn
 * applications included, since nobody can apply twice.
 *
 * If they agreed to it, adverts that mean the same in other words are there as
 * well, with `byMeaning`, and closeness counts for the order. The score of each
 * is what it is without that.
 */
export async function jobsForCandidate(userId: number) {
  const profile = await loadMatchProfile(userId)
  const slugs = profile.skills.map((skill) => skill.slug)
  const jobs = slugs.length ? await jobsWithSkills(userId, slugs) : []
  const meaning = await advertsByMeaning(userId, {
    jobIds: jobs.map((job) => job.id),
    skillSlugs: slugs,
  })

  const now = new Date()
  const entries = jobs.map((job) => ({
    job,
    match: matchScore(job, profile, now),
    closeness: meaning?.compared.get(job.id) ?? null,
    byMeaning: false,
  }))
  for (const { job, closeness } of meaning?.others ?? []) {
    entries.push({ job, match: matchScore(job, profile, now), closeness, byMeaning: true })
  }
  // Without any meaning this is the order of the scores.
  return { hasSkills: slugs.length > 0, jobs: rankForCandidate(entries).slice(0, JOBS_FOR_YOU) }
}

/** Newest first, so that of equal ones the newest comes first. */
async function jobsWithSkills(userId: number, slugs: string[]) {
  const jobs = await Job.query()
    .withScopes((scopes) => scopes.listed())
    .joinRaw(
      `join (
         select job_tags.job_id, count(*) as shared
         from job_tags join tags on tags.id = job_tags.tag_id
         where tags.slug = any(?)
         group by job_tags.job_id
       ) fitting on fitting.job_id = jobs.id`,
      [slugs]
    )
    .whereNotExists((applied) =>
      applied
        .from('applications')
        .whereColumn('applications.job_id', 'jobs.id')
        .where('applications.candidate_id', userId)
    )
    .select('jobs.*')
    .orderBy('fitting.shared', 'desc')
    .orderBy('jobs.published_at', 'desc')
    .orderBy('jobs.id', 'desc')
    .limit(COMPARED_JOBS)
    .preload('company')
    .preload('tags')

  return jobs.sort((a, b) => b.publishedAt!.toMillis() - a.publishedAt!.toMillis() || b.id - a.id)
}

async function loadMatchProfile(userId: number): Promise<MatchProfile> {
  const { skills, experiences } = await loadStructuredProfile(userId)
  const profile = await CandidateProfile.find(userId)
  return { skills, experiences, location: profile?.location }
}

/**
 * What to sync an advert's tags with. Requirements name their tag as the
 * form does and are matched by slug; a tag without one is nice to have.
 * Without any requirements at all the tags keep what they had, so a caller
 * that only knows about tags does not wipe them.
 */
export function tagsWithRequirements(
  tags: Tag[],
  requirements?: Array<{ tag: string; required: boolean; minYears?: number }>
) {
  if (!requirements) return tags.map((tag) => tag.id)
  const bySlug = new Map(requirements.map((asked) => [tagSlug(asked.tag), asked]))
  return Object.fromEntries(
    tags.map((tag) => {
      const asked = bySlug.get(tag.slug)
      return [tag.id, { required: asked?.required ?? false, min_years: asked?.minYears ?? null }]
    })
  )
}

/** The same for a copy of an advert. */
export function copiedTags(job: Job) {
  const skills = new Map(job.skills.map((skill) => [skill.slug, skill]))
  return Object.fromEntries(
    job.tags.map((tag) => {
      const { required, minYears } = skills.get(tag.slug)!
      return [tag.id, { required, min_years: minYears }]
    })
  )
}
