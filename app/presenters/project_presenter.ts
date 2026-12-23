import ProjectEvent from '#models/project_event'
import type Project from '#models/project'
import ProjectPerson from '#models/project_person'
import type User from '#models/user'
import { contactStatus } from '#domain/contact_requests'
import { companyWithClient } from '#domain/house'
import { openPlaces, overlaps, type PlaceCounts } from '#domain/projects'
import { talentCard } from '#domain/talent'
import {
  otherProjects,
  type OtherProject,
  type Relation,
  type choosePeople,
  type poolFor,
} from '#services/project_people'
import { countPlaces, countsOf, offerStamp } from '#services/project_places'

/* ------------------------------------------------------------- for the team */

export async function serializeProjects(projects: Project[]) {
  const counts = await countPlaces(projects)
  return projects.map((project) => ({
    id: project.id,
    title: project.title,
    client: project.client,
    state: project.state,
    ...project.period,
    counts: counts.get(project.id)!,
  }))
}

/** Where the team reads about somebody: what the company got from them. */
const pageOf = ({ type, id }: Relation) =>
  type === 'application' ? `/employer/applications/${id}` : '/employer/contact-requests'

function personForTeam(person: ProjectPerson, elsewhere: Map<number, OtherProject[]>) {
  const { application, contactRequest } = person
  return {
    id: person.id,
    name: application?.candidateName ?? contactRequest?.sharedName ?? 'Somebody',
    page: application
      ? pageOf({ type: 'application', id: application.id })
      : contactRequest
        ? pageOf({ type: 'contact', id: contactRequest.id })
        : null,
    status: person.statusNow,
    startsOn: person.startsOn,
    elsewhere: elsewhere.get(person.candidateId) ?? [],
  }
}

/** Everybody in the project, and what happened to the order of the list. */
export async function serializeProject(project: Project) {
  const people = await ProjectPerson.query()
    .where('project_id', project.id)
    .preload('application')
    .preload('contactRequest')
    .preload('events')
    .orderBy('id')
  const events = await ProjectEvent.query()
    .where('project_id', project.id)
    .where('kind', 'moved')
    .preload('actor')
    .orderBy('id', 'desc')
    .limit(20)
  const deleted = await ProjectEvent.query()
    .where('project_id', project.id)
    .where('kind', 'deleted')
    .count('* as total')
    .first()
  const inside = people.filter((person) =>
    ['offered', 'placed', 'waiting'].includes(person.statusNow)
  )
  const elsewhere = await otherProjects(
    project.companyId,
    project,
    inside.map((person) => person.candidateId)
  )
  const show = (person: ProjectPerson) => personForTeam(person, elsewhere)
  const nameOf = new Map(people.map((person) => [person.id, show(person).name]))
  const starts = (person: ProjectPerson) => person.startsOn ?? project.startsOn

  return {
    project: {
      id: project.id,
      title: project.title,
      description: project.description,
      client: project.client,
      state: project.state,
      ...project.period,
      skills: project.skills,
      adverts: project.adverts.map(({ id, title, status }) => ({ id, title, status })),
      canDelete: people.length === 0,
    },
    counts: await countsOf(project),
    placed: people
      .filter((person) => person.status === 'placed')
      .sort((a, b) => starts(a).localeCompare(starts(b)) || a.id - b.id)
      .map((person) => ({ ...show(person), startsOn: starts(person) })),
    offered: people
      .filter((person) => person.statusNow === 'offered')
      .map((person) => ({
        ...show(person),
        startsOn: starts(person),
        answerBy: person.answerBy!,
        fromList: person.position !== null,
      })),
    waiting: people
      .filter((person) => person.status === 'waiting')
      .sort((a, b) => a.position! - b.position! || a.id - b.id)
      .map(show),
    others: people
      .filter((person) => ['declined', 'ended', 'left', 'removed'].includes(person.statusNow))
      .map((person) => ({
        ...show(person),
        // Theirs or ours to say; of a no and of no answer there is nothing.
        reason:
          person.status === 'removed'
            ? (person.events.filter((event) => event.kind === 'removed').at(-1)?.reason ?? null)
            : null,
      })),
    moves: events.map((event) => ({
      id: event.id,
      name: nameOf.get(event.personId!) ?? 'Somebody',
      from: event.fromPosition!,
      to: event.toPosition!,
      reason: event.reason,
      by: event.actor?.fullName ?? 'Former member',
      at: event.createdAt.toISO(),
    })),
    deletedAccounts: Number(deleted!.$extras.total),
  }
}

/** The people to choose from. Ids are of what the company got, never of accounts. */
export function serializeChoice(choice: Awaited<ReturnType<typeof choosePeople>>) {
  return {
    counts: choice.counts,
    people: choice.entries.map(({ person, problem, match }) => ({
      type: person.relation.type,
      id: person.relation.id,
      page: pageOf(person.relation),
      name: person.name,
      since: person.since.toISOString(),
      application: person.application && {
        status: person.application.status,
        jobTitle: person.application.jobTitle,
      },
      problem,
      match,
      elsewhere: choice.elsewhere.get(person.candidateId) ?? [],
    })),
    meta: { currentPage: choice.currentPage, lastPage: choice.lastPage },
  }
}

/**
 * People from the pool, with what a search there shows and nothing else: no
 * user id, and not a word about whether they are among the others.
 */
export function serializePool(pool: Awaited<ReturnType<typeof poolFor>>) {
  if (!pool) return null
  const now = new Date()
  return {
    total: pool.total,
    isCut: pool.isCut,
    advertId: pool.advertId,
    people: pool.entries.map(({ source, userId, match }) => {
      const request = pool.lastRequests.get(userId)
      return {
        candidate: talentCard(source, now),
        asked: request
          ? contactStatus({ status: request.status, expiresAt: request.expiresAt.toJSDate() }, now)
          : null,
        match,
      }
    }),
    meta: { currentPage: pool.currentPage, lastPage: pool.lastPage },
  }
}

/** On an application, for the team: the projects that were offered because of it. */
export async function projectsOfApplicant(applicationId: number) {
  const rows = await ProjectPerson.query()
    .where('application_id', applicationId)
    .preload('project')
    .orderBy('id', 'desc')
  return rows.map((person) => ({
    id: person.projectId,
    title: person.project.title,
    status: person.statusNow,
  }))
}

/* -------------------------------------------------------- for the candidate */

/** Everything a candidate was offered, what waits for an answer first. */
export async function placesOfCandidate(userId: number) {
  const rows = await ProjectPerson.query()
    .where('candidate_id', userId)
    .preload('project', (project) => project.preload('company'))
    .orderBy('id', 'desc')
  return rows
    .map(({ id, project, statusNow, answerBy, startsOn }) => ({
      id,
      title: project.title,
      company: companyWithClient(project.company.name, project.client),
      status: statusNow,
      answerBy,
      startsOn: startsOn ?? project.startsOn,
      endsOn: project.endsOn,
    }))
    .sort((a, b) => Number(b.status === 'offered') - Number(a.status === 'offered'))
}

/** On the page of an application. */
export async function placeOnApplication(applicationId: number) {
  const person = await ProjectPerson.query()
    .where('application_id', applicationId)
    .preload('project')
    .orderBy('id', 'desc')
    .first()
  return person && { id: person.id, title: person.project.title, status: person.statusNow }
}

/**
 * The offer as the person reads it. Of the others only what decides about
 * their own answer: whether all places are taken, and whether more people were
 * asked than there are places.
 */
export async function serializePlace(person: ProjectPerson, user: User) {
  const { project } = person
  const { company } = project
  const counts: PlaceCounts = await countsOf(project)
  const period = { startsOn: person.startsOn ?? project.startsOn, endsOn: project.endsOn }
  const status = person.statusNow
  const last = await ProjectEvent.query()
    .where('person_id', person.id)
    .orderBy('id', 'desc')
    .first()

  // In whatever company: this is for their own eyes.
  const others = await ProjectPerson.query()
    .where('candidate_id', user.id)
    .where('status', 'placed')
    .whereNot('id', person.id)
    .preload('project', (other) => other.preload('company'))
    .orderBy('id')
  return {
    id: person.id,
    status,
    stamp: offerStamp(person, project),
    answerBy: person.answerBy,
    ...period,
    company: { name: company.name, isHouse: company.isHouse, isSuspended: company.isSuspended },
    client: project.client,
    title: project.title,
    description: project.description,
    skills: project.skills.map(({ name, required, minYears }) => ({ name, required, minYears })),
    places: project.places,
    state: project.state,
    isFull: openPlaces(counts) === 0,
    moreAsked: status === 'offered' && counts.offered > openPlaces(counts),
    reason: status === 'removed' && last?.kind === 'removed' ? last.reason : null,
    sameTime: others
      .map(({ startsOn, project: other }) => ({
        title: other.title,
        company: other.company.name,
        startsOn: startsOn ?? other.startsOn,
        endsOn: other.endsOn,
      }))
      .filter((other) => overlaps(other, period)),
  }
}
