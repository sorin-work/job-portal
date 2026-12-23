import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import type { ApplicationStatus } from '#models/application'
import type Company from '#models/company'
import ContactRequest from '#models/contact_request'
import type Project from '#models/project'
import ProjectPerson from '#models/project_person'
import type TalentProfile from '#models/talent_profile'
import { matchScore, rankByMatch, type Match } from '#domain/matching'
import { readSnapshot } from '#domain/profile'
import { offerProblem, overlaps, projectAsks, type Period } from '#domain/projects'
import { poolMatchProfile } from '#domain/shortlist'
import type { TalentSource } from '#domain/talent'
import { openAdverts } from '#services/contact_request_service'
import { loadTalentSources, visibleTo } from '#services/talent_service'

/**
 * Who a company can offer a place to: people it knows. That is somebody who
 * applied to an advert of the project, or who said yes to a contact request
 * of the company. Everybody else in the talent pool stays nameless here and
 * has to be asked to talk first, by the rules of docs/talent-pool.md.
 *
 * Nothing here says that somebody nameless is one of the people with a name.
 */

const PER_PAGE = 100
const POOL_PER_PAGE = 50
/** Of the people in the pool that share the most skills, how many are compared. */
const COMPARED_PEOPLE = 500

/** How the company knows somebody, which is also what a selection names. */
export type Relation = { type: 'application' | 'contact'; id: number }

export type Known = {
  relation: Relation
  /** For the server only. */
  candidateId: number
  name: string
  since: Date
  application: { status: ApplicationStatus; jobId: number; jobTitle: string } | null
  /** Known by a contact request, and the company finds them in the pool. */
  inPool: boolean
}

export type Selection = { applications: number[]; contacts: number[] }

/**
 * The people a project can draw from, each once. An application decides
 * over a contact request: who withdrew it is not asked by another way.
 * `only` looks up a selection; ids of anybody else are simply not in the
 * answer.
 */
export async function peopleKnownTo(
  company: Company,
  project: Project,
  only?: Selection,
  trx?: TransactionClientContract
): Promise<Known[]> {
  const applied = () =>
    Application.query({ client: trx })
      .whereNotNull('candidate_id')
      .whereHas('job', (job) => job.where('company_id', company.id))
      .where((q) =>
        q
          .whereIn('job_id', (sub) =>
            sub.from('project_adverts').where('project_id', project.id).select('job_id')
          )
          // A yes to an invitation, whatever advert it was for.
          .orWhereExists((sub) =>
            sub
              .from('contact_requests')
              .whereColumn('contact_requests.application_id', 'applications.id')
              .where('contact_requests.company_id', company.id)
              .where('contact_requests.status', 'accepted')
          )
      )
  const applications = applied().preload('job').orderBy('id', 'desc')
  if (only) applications.whereIn('id', only.applications)
  const contacts = ContactRequest.query({ client: trx })
    .where('company_id', company.id)
    .where('status', 'accepted')
    .whereNull('application_id')
    .whereNotIn('candidate_id', applied().select('candidate_id'))
    .orderBy('id', 'desc')
  if (only) contacts.whereIn('id', only.contacts)

  const known = new Map<number, Known>()
  const over = (status: ApplicationStatus) => status === 'withdrawn' || status === 'rejected'
  for (const row of await applications) {
    const before = known.get(row.candidateId!)
    // The newest one, unless only an older one still counts.
    if (before && (over(row.status) || !over(before.application!.status))) continue
    known.set(row.candidateId!, {
      relation: { type: 'application', id: row.id },
      candidateId: row.candidateId!,
      name: row.candidateName,
      since: row.createdAt.toJSDate(),
      application: { status: row.status, jobId: row.jobId, jobTitle: row.job.title },
      inPool: false,
    })
  }

  const requests = await contacts
  const found = requests.length
    ? await visibleTo(company, trx).whereIn(
        'user_id',
        requests.map((request) => request.candidateId)
      )
    : []
  const visible = new Set(found.map((row) => row.userId))
  for (const request of requests) {
    if (known.has(request.candidateId)) continue
    known.set(request.candidateId, {
      relation: { type: 'contact', id: request.id },
      candidateId: request.candidateId,
      name: request.sharedName ?? 'Somebody from the talent pool',
      since: (request.answeredAt ?? request.createdAt).toJSDate(),
      application: null,
      inPool: visible.has(request.candidateId),
    })
  }
  return [...known.values()]
}

/** Where these people are in the project, by candidate. */
export async function placesOf(
  projectId: number,
  candidateIds: number[],
  trx?: TransactionClientContract
) {
  const rows = await ProjectPerson.query({ client: trx })
    .where('project_id', projectId)
    .whereIn('candidate_id', candidateIds)
  return new Map(rows.map((row) => [row.candidateId, row]))
}

/** Why somebody cannot be offered a place, or null. */
export function problemOf(person: Known, place: ProjectPerson | undefined) {
  return offerProblem({
    place: place
      ? {
          status: place.statusNow,
          // One that ran out counts, also before the scheduler has written it down.
          unanswered:
            place.unanswered + Number(place.statusNow === 'ended' && place.status !== 'ended'),
        }
      : null,
    application: person.application?.status ?? null,
    inPool: person.inPool,
  })
}

/**
 * What the company may compare these people by: the copy of the profile an
 * application came with, or what the talent pool shows of a contact. Never
 * the one instead of the other.
 */
export async function matchesFor(company: Company, project: Project, people: Known[]) {
  const asks = projectAsks(project.skills)
  const matches = new Map<number, Match>()
  const ids = (type: Relation['type']) =>
    people.filter((person) => person.relation.type === type).map((person) => person.relation.id)

  const applications = await Application.query()
    .whereIn('id', ids('application'))
    .select('id', 'candidate_id', 'created_at', 'profile_snapshot')
  for (const { candidateId, profileSnapshot, createdAt } of applications) {
    if (candidateId === null) continue
    matches.set(candidateId, matchScore(asks, readSnapshot(profileSnapshot), createdAt.toJSDate()))
  }
  const contacts = people.filter((person) => person.relation.type === 'contact')
  const profiles = contacts.length
    ? await visibleTo(company).whereIn(
        'user_id',
        contacts.map((person) => person.candidateId)
      )
    : []
  const now = new Date()
  const sources = await loadTalentSources(profiles)
  for (const [index, source] of sources.entries()) {
    matches.set(profiles[index].userId, matchScore(asks, poolMatchProfile(source, now), now))
  }
  return matches
}

const NO_PROFILE: Match = { known: false, why: 'no_profile' }

/** One page of the people who can be chosen, best match first. */
export async function choosePeople(
  company: Company,
  project: Project,
  options: { stage: string | null; everybody: boolean; page: number }
) {
  const all = await peopleKnownTo(company, project)
  const places = await placesOf(
    project.id,
    all.map((person) => person.candidateId)
  )
  const inStage = options.stage
    ? all.filter((person) => (person.application?.status ?? 'contact') === options.stage)
    : all
  const listed = inStage.map((person) => ({
    person,
    problem: problemOf(person, places.get(person.candidateId)),
  }))
  const free = listed.filter((entry) => !entry.problem)
  const wanted = options.everybody ? listed : free
  wanted.sort((a, b) => b.person.since.getTime() - a.person.since.getTime())

  const matches = await matchesFor(
    company,
    project,
    wanted.map((entry) => entry.person)
  )
  const { known, unknown } = rankByMatch(
    wanted.map((entry) => ({
      item: entry,
      match: matches.get(entry.person.candidateId) ?? NO_PROFILE,
    }))
  )
  const ranked = [...known, ...unknown]
  const shown = ranked.slice((options.page - 1) * PER_PAGE, options.page * PER_PAGE)
  return {
    counts: { free: free.length, everybody: listed.length },
    entries: shown.map(({ item, match }) => ({ ...item, match })),
    elsewhere: await otherProjects(
      company.id,
      project,
      shown.map(({ item }) => item.person.candidateId)
    ),
    currentPage: options.page,
    lastPage: Math.max(1, Math.ceil(ranked.length / PER_PAGE)),
  }
}

export type OtherProject = Period & { title: string }

/**
 * Projects of the same company in which these people have a place at the
 * same time. Those of other companies are nobody's business but theirs.
 */
export async function otherProjects(companyId: number, project: Project, candidateIds: number[]) {
  const rows = await ProjectPerson.query()
    .whereIn('candidate_id', candidateIds)
    .where('status', 'placed')
    .whereNot('project_id', project.id)
    .whereHas('project', (q) => q.where('company_id', companyId))
    .preload('project')
    .orderBy('id')
  const found = new Map<number, OtherProject[]>()
  for (const { candidateId, project: other, startsOn } of rows) {
    const period = { startsOn: startsOn ?? other.startsOn, endsOn: other.endsOn }
    if (!overlaps(period, project.period)) continue
    found.set(candidateId, [...(found.get(candidateId) ?? []), { title: other.title, ...period }])
  }
  return found
}

/**
 * Nameless people from the talent pool with a skill the project asks for.
 * The rules are those of the pool: only with an open advert, nobody who hides,
 * no skill that is withheld. Somebody who applied as well is in here all the
 * same, because leaving them out would tell. Only people who said yes to this
 * company are not, since it knows them.
 */
export async function poolFor(company: Company, project: Project, page: number) {
  const adverts = await openAdverts(company.id)
  if (!adverts.length) return null
  const people: TalentProfile[] = await visibleTo(company)
    .joinRaw(
      `join (
         select candidate_skills.user_id, count(*) as shared
         from candidate_skills
         join tags on tags.id = candidate_skills.tag_id
         join talent_profiles as pool on pool.user_id = candidate_skills.user_id
         where tags.slug = any(?) and not candidate_skills.tag_id = any(pool.withheld_tag_ids)
         group by candidate_skills.user_id
       ) fitting on fitting.user_id = talent_profiles.user_id`,
      [project.skills.map((skill) => skill.slug)]
    )
    .whereNotExists((known) =>
      known
        .from('contact_requests')
        .whereColumn('contact_requests.candidate_id', 'talent_profiles.user_id')
        .where('contact_requests.company_id', company.id)
        .where('contact_requests.status', 'accepted')
    )
    .select('talent_profiles.*')
    .orderBy('fitting.shared', 'desc')
    .orderBy('talent_profiles.visible_since', 'desc')
    .orderBy('talent_profiles.user_id', 'desc')
    .limit(COMPARED_PEOPLE)

  const now = new Date()
  const asks = projectAsks(project.skills)
  const sources = await loadTalentSources(people)
  const { known, unknown } = rankByMatch<{ userId: number; source: TalentSource }>(
    sources.map((source, index) => ({
      item: { userId: people[index].userId, source },
      match: matchScore(asks, poolMatchProfile(source, now), now),
    }))
  )
  const ranked = [...known, ...unknown]
  const shown = ranked.slice((page - 1) * POOL_PER_PAGE, page * POOL_PER_PAGE)
  const requests = await ContactRequest.query()
    .where('company_id', company.id)
    .whereIn(
      'candidate_id',
      shown.map(({ item }) => item.userId)
    )
    .orderBy('created_at', 'asc')
    .orderBy('id', 'asc')
  const feeding = new Set(project.adverts.map((job) => job.id))
  return {
    total: people.length,
    /** There may be more people in the pool than were compared. */
    isCut: people.length === COMPARED_PEOPLE,
    /** The advert a request is about: one of the project's, if one is open. */
    advertId: (adverts.find((job) => feeding.has(job.id)) ?? adverts[0]).id,
    entries: shown.map(({ item, match }) => ({ source: item.source, userId: item.userId, match })),
    lastRequests: new Map(requests.map((request) => [request.candidateId, request])),
    currentPage: page,
    lastPage: Math.max(1, Math.ceil(ranked.length / POOL_PER_PAGE)),
  }
}
