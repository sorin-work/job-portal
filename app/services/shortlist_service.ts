import Application from '#models/application'
import type Company from '#models/company'
import ContactRequest from '#models/contact_request'
import type Job from '#models/job'
import type TalentProfile from '#models/talent_profile'
import { matchScore, rankByMatch, type Match } from '#domain/matching'
import { STAGES, isActive } from '#domain/pipeline'
import { poolMatchProfile, type ShortlistPart } from '#domain/shortlist'
import type { TalentSource } from '#domain/talent'
import { openAdverts } from '#services/contact_request_service'
import { matchApplication } from '#services/match_service'
import { loadTalentSources, visibleTo } from '#services/talent_service'

/** Of the people in the pool that share the most skills, how many are compared. */
export const COMPARED_PEOPLE = 500
const PER_PAGE = 50
const ACTIVE_STAGES = STAGES.filter(isActive)

type Entry =
  { type: 'applicant'; id: number } | { type: 'pool'; userId: number; source: TalentSource }

/**
 * One page of the shortlist of an advert: everybody who applied and is still
 * in the running, and the people from the talent pool with a skill the advert
 * asks for, best match first. Like every match it is worked out for the page
 * and stored nowhere.
 *
 * Somebody from the pool who applied as well is in it twice, and the answer
 * says nothing about it: leaving them out would show the company who it is.
 * Only after a yes to an invitation for this advert are they one.
 */
export async function shortlist(
  company: Company,
  job: Job,
  options: { part: ShortlistPart; page: number }
) {
  if (!job.$preloaded.tags) await job.load('tags')
  const now = new Date()
  const isOpen = (await openAdverts(company.id).where('jobs.id', job.id).first()) !== null

  const applications = await Application.query()
    .where('job_id', job.id)
    .whereIn('status', ACTIVE_STAGES)
    .whereNull('anonymised_at')
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .select('id', 'created_at', 'profile_snapshot')
  // Nobody can be invited to an advert that is not open.
  const people = isOpen ? await fittingPeople(company, job) : []
  const sources = await loadTalentSources(people)

  const entries: Array<{ item: Entry; match: Match }> = []
  // First, so that of equal scores those who applied come first.
  if (options.part !== 'pool') {
    for (const application of applications) {
      entries.push({
        item: { type: 'applicant', id: application.id },
        match: matchApplication(job, application),
      })
    }
  }
  if (options.part !== 'applicants') {
    for (const [index, source] of sources.entries()) {
      entries.push({
        item: { type: 'pool', userId: people[index].userId, source },
        match: matchScore(job, poolMatchProfile(source, now), now),
      })
    }
  }

  const { known, unknown } = rankByMatch(entries)
  const shown = [...known, ...unknown].slice((options.page - 1) * PER_PAGE, options.page * PER_PAGE)
  return {
    isOpen,
    counts: { applicants: applications.length, pool: people.length },
    /** There may be more people in the pool than were compared. */
    poolIsCut: people.length === COMPARED_PEOPLE,
    unknown: unknown.length,
    currentPage: options.page,
    lastPage: Math.max(1, Math.ceil(entries.length / PER_PAGE)),
    entries: shown,
    ...(await loadShown(
      company,
      shown.map((entry) => entry.item)
    )),
  }
}

/**
 * People this company may see who have at least one skill of the advert,
 * those with the most first. A skill that is withheld from the company does
 * not count, or being listed here would confirm it.
 */
async function fittingPeople(company: Company, job: Job): Promise<TalentProfile[]> {
  return visibleTo(company)
    .joinRaw(
      `join (
         select candidate_skills.user_id, count(*) as shared
         from job_tags
         join candidate_skills on candidate_skills.tag_id = job_tags.tag_id
         join talent_profiles as pool on pool.user_id = candidate_skills.user_id
         where job_tags.job_id = ? and not candidate_skills.tag_id = any(pool.withheld_tag_ids)
         group by candidate_skills.user_id
       ) fitting on fitting.user_id = talent_profiles.user_id`,
      [job.id]
    )
    .whereNotExists((invited) =>
      invited
        .from('contact_requests')
        .whereColumn('contact_requests.candidate_id', 'talent_profiles.user_id')
        .where('contact_requests.job_id', job.id)
        .whereNotNull('contact_requests.application_id')
    )
    .select('talent_profiles.*')
    .orderBy('fitting.shared', 'desc')
    .orderBy('talent_profiles.visible_since', 'desc')
    .orderBy('talent_profiles.user_id', 'desc')
    .limit(COMPARED_PEOPLE)
}

/** What the page needs to know about those on it, and only about them. */
async function loadShown(company: Company, items: Entry[]) {
  const applicationIds = items.flatMap((item) => (item.type === 'applicant' ? [item.id] : []))
  const userIds = items.flatMap((item) => (item.type === 'pool' ? [item.userId] : []))
  const applications = await Application.query().whereIn('id', applicationIds)
  const requests = await ContactRequest.query()
    .where('company_id', company.id)
    .whereIn('candidate_id', userIds)
    .orderBy('created_at', 'asc')
    .orderBy('id', 'asc')
  return {
    applications: new Map(applications.map((application) => [application.id, application])),
    /** The last request to each, about whichever advert. */
    lastRequests: new Map(requests.map((request) => [request.candidateId, request])),
  }
}
