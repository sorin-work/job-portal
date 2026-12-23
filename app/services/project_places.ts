import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import Project from '#models/project'
import ProjectEvent, { type ProjectEventKind } from '#models/project_event'
import ProjectPerson from '#models/project_person'
import User from '#models/user'
import ProjectNewsNotification, { type ProjectNews } from '#mails/project_news_notification'
import ProjectOfferNotification from '#mails/project_offer_notification'
import ProjectTeamNotification, { type TeamNews } from '#mails/project_team_notification'
import {
  defaultStart,
  endOfDay,
  moveTo,
  offerTermsProblem,
  openPlaces,
  unofferedPlaces,
  type PlaceCounts,
  type PlaceStatus,
} from '#domain/projects'
import { mailAddressesOf } from '#services/company_people'
import {
  peopleKnownTo,
  placesOf,
  problemOf,
  type Known,
  type Selection,
} from '#services/project_people'

/**
 * Places in a project: offering them, the answers, the waiting list, and
 * what happens to all that when an application, an account or a company
 * changes.
 *
 * Whether there is a place left is decided under the lock of the project's
 * row, one after the other. Everything locks in the same order, or two of
 * them could wait for each other: users, applications, projects (by id), then
 * the rows of people.
 */

/** Something that cannot be done now; the message is for whoever tried. */
export class ProjectRefused extends Error {
  constructor(
    message: string,
    readonly field: string | null = null
  ) {
    super(message)
  }
}

const SUSPENDED = 'Your company is suspended, so nobody can be offered a place.'
const CHANGED = 'The waiting list has changed since you opened the page. Please look again.'

/* ---------------------------------------------------------------- reading */

const countOf = (count: number, one: string, many: string) =>
  `${count || 'no'} ${count === 1 || !count ? one : many}`

type CountRow = { project_id: number; placed: string; offered: string; waiting: string }

/** Who has a place, an open offer or a spot on the list, per project. */
export async function countPlaces(
  projects: Project[],
  trx?: TransactionClientContract
): Promise<Map<number, PlaceCounts>> {
  const rows: CountRow[] = await (trx ?? db)
    .from('project_people')
    .whereIn(
      'project_id',
      projects.map((project) => project.id)
    )
    .groupBy('project_id')
    .select(
      'project_id',
      db.raw("count(*) filter (where status = 'placed') as placed"),
      db.raw("count(*) filter (where status = 'offered' and expires_at > ?) as offered", [
        new Date(),
      ]),
      db.raw("count(*) filter (where status = 'waiting') as waiting")
    )
  const byId = new Map(rows.map((row) => [row.project_id, row]))
  return new Map(
    projects.map(({ id, places }) => {
      const row = byId.get(id)
      return [
        id,
        {
          places,
          placed: Number(row?.placed ?? 0),
          offered: Number(row?.offered ?? 0),
          waiting: Number(row?.waiting ?? 0),
        },
      ]
    })
  )
}

/* --------------------------------------------------------------- changing */

export async function lockProject(id: number, trx: TransactionClientContract) {
  const project = await Project.query({ client: trx }).where('id', id).forUpdate().firstOrFail()
  await endOverdueIn(project.id, trx)
  return project
}

/** The same for one project. */
export async function countsOf(project: Project, trx?: TransactionClientContract) {
  const counts = await countPlaces([project], trx)
  return counts.get(project.id)!
}

const isPast = (person: ProjectPerson) => person.expiresAt !== null && person.statusNow === 'ended'

/** Offers nobody answered in time. Needs the project locked. */
async function endOverdueIn(projectId: number, trx: TransactionClientContract) {
  const rows = await ProjectPerson.query({ client: trx })
    .where('project_id', projectId)
    .where('status', 'offered')
    .orderBy('id')
  const overdue = rows.filter(isPast)
  for (const person of overdue) {
    person.unanswered += 1
    await setStatus(person, 'ended', trx)
  }
  return overdue.length
}

/** Changes where somebody is and writes it down. */
async function setStatus(
  person: ProjectPerson,
  status: PlaceStatus,
  trx: TransactionClientContract,
  note: { actor?: User; reason?: string } = {}
) {
  person.useTransaction(trx)
  person.status = status
  if (status !== 'offered' && status !== 'waiting') person.position = null
  await person.save()
  await writeDown(person, status, trx, note)
}

async function writeDown(
  person: ProjectPerson,
  kind: ProjectEventKind,
  trx: TransactionClientContract,
  note: { actor?: User; reason?: string; from?: number; to?: number } = {}
) {
  await ProjectEvent.create(
    {
      projectId: person.projectId,
      personId: person.id,
      actorId: note.actor?.id ?? null,
      kind,
      fromPosition: note.from ?? null,
      toPosition: note.to ?? null,
      reason: note.reason ?? null,
    },
    { client: trx }
  )
}

/** By email, and with the transaction. The reason somebody gave is only on the page. */
export async function tellPeople(
  people: Array<{ person: ProjectPerson; news: ProjectNews }>,
  project: Project,
  trx: TransactionClientContract
) {
  if (!people.length) return
  const company = await Company.findOrFail(project.companyId, { client: trx })
  const users = await User.query({ client: trx }).whereIn(
    'id',
    people.map(({ person }) => person.candidateId)
  )
  const byId = new Map(users.map((user) => [user.id, user]))
  for (const { person, news } of people) {
    const user = byId.get(person.candidateId)
    if (!user) continue
    await mail.sendLater(new ProjectNewsNotification({ person, user, project, company, news }), {
      client: trx,
    })
  }
}

async function tellTeam(project: Project, news: TeamNews, trx: TransactionClientContract) {
  const team = await mailAddressesOf(project.companyId, 'applications', 'company', {
    needs: 'projects.manage',
    trx,
  })
  if (!team.length) return
  await mail.sendLater(new ProjectTeamNotification(team, project, news), { client: trx })
}

/** For an offer: whether the company and the project take people now. */
async function refuseUnlessOpen(project: Project, trx: TransactionClientContract) {
  const company = await Company.findOrFail(project.companyId, { client: trx })
  if (company.isSuspended) throw new ProjectRefused(SUSPENDED)
  if (project.state === 'closed') {
    throw new ProjectRefused('The project is closed. Open it again to offer places.')
  }
  if (project.state === 'over') {
    throw new ProjectRefused('The project is over. Change its end to offer places.')
  }
  return company
}

/* ---------------------------------------------------------- what the team does */

export type OfferTerms = {
  answerBy: string
  /** Null is with the project. Left out, it follows from the dates. */
  startsOn?: string | null
}

export type OfferResult = {
  offered: string[]
  /** Everybody who was chosen and gets no offer, and why. */
  leftOut: Array<{ name: string; reason: string }>
}

/**
 * Offers a place to the people chosen, all at once. Whoever cannot get an
 * offer is left out and named with the reason; the others get theirs.
 *
 * More offers than open places need `moreThanOpen`: a yes can lead to the
 * waiting list then, which every offer says.
 */
export async function offerPlaces(
  company: Company,
  projectId: number,
  actor: User,
  selection: Selection,
  terms: OfferTerms & { moreThanOpen: boolean }
): Promise<OfferResult> {
  return db.transaction(async (trx) => {
    // First unlocked, to know whose rows to lock; what counts is read after.
    const draft = await Project.query({ client: trx })
      .where('company_id', company.id)
      .where('id', projectId)
      .firstOrFail()
    const candidates = await peopleKnownTo(company, draft, selection, trx)
    // An account being deleted, somebody switching the pool off, and an
    // application being withdrawn come either before this or after it.
    const users = await User.query({ client: trx })
      .whereIn(
        'id',
        candidates.map((person) => person.candidateId)
      )
      .orderBy('id')
      .forShare()
    await trx
      .from('applications')
      .whereIn('id', selection.applications)
      .orderBy('id')
      .forShare()
      .select('id')
    const project = await lockProject(projectId, trx)
    await refuseUnlessOpen(project, trx)
    const startsOn = checkTerms(project, terms)

    const present = new Map(users.map((user) => [user.id, user]))
    const found = await peopleKnownTo(company, project, selection, trx)
    const known = found.filter((person) => present.has(person.candidateId))
    const places = await placesOf(
      project.id,
      known.map((person) => person.candidateId),
      trx
    )
    const leftOut: OfferResult['leftOut'] = []
    const free: Known[] = []
    for (const person of known) {
      const reason = problemOf(person, places.get(person.candidateId))
      if (reason) leftOut.push({ name: person.name, reason })
      else free.push(person)
    }
    const chosen = selection.applications.length + selection.contacts.length
    if (chosen > known.length) {
      const missing = chosen - known.length
      leftOut.push({
        name: missing === 1 ? 'One of those chosen' : `${missing} of those chosen`,
        reason: 'cannot be found among the people of this project any more',
      })
    }

    const counts = await countsOf(project, trx)
    if (free.length > unofferedPlaces(counts) && !terms.moreThanOpen) {
      const left = unofferedPlaces(counts)
      throw new ProjectRefused(
        `Nobody was asked yet. You chose ${countOf(free.length, 'person', 'people')}, and ${countOf(left, 'place is', 'places are')} open without an offer. Choose fewer, or tick that you want to ask more people than there are places.`,
        'moreThanOpen'
      )
    }

    const sender = { project, company, actor, terms: { answerBy: terms.answerBy, startsOn }, trx }
    for (const person of free) {
      const { relation, candidateId } = person
      const row = places.get(candidateId) ?? new ProjectPerson()
      row.merge({
        projectId: project.id,
        candidateId,
        applicationId: relation.type === 'application' ? relation.id : null,
        contactRequestId: relation.type === 'contact' ? relation.id : null,
        offers: row.offers ?? 0,
        unanswered: row.unanswered ?? 0,
        position: null,
      })
      await sendOffer(row, present.get(candidateId)!, sender)
    }
    return { offered: free.map((person) => person.name), leftOut }
  })
}

/**
 * Offers the open places to those next on the waiting list. `expected` are
 * the people the page named, so that a click does not reach somebody else
 * after the list has changed.
 */
export async function offerNext(
  project: Project,
  actor: User,
  expected: number[],
  terms: OfferTerms
) {
  return db.transaction(async (trx) => {
    const locked = await lockProject(project.id, trx)
    const company = await refuseUnlessOpen(locked, trx)
    const startsOn = checkTerms(locked, terms)
    const free = unofferedPlaces(await countsOf(locked, trx))
    if (!free) throw new ProjectRefused('No place is open that has not been offered.')
    const list = await waitingList(locked.id, trx)
    const next = list.slice(0, expected.length)
    if (!next.length || next.some((person, index) => person.id !== expected[index])) {
      throw new ProjectRefused(CHANGED)
    }
    if (next.length > free) {
      throw new ProjectRefused(`Only ${free} ${free === 1 ? 'place is' : 'places are'} open.`)
    }
    const sender = {
      project: locked,
      company,
      actor,
      terms: { answerBy: terms.answerBy, startsOn },
      trx,
    }
    for (const person of next) {
      await sendOffer(person, await User.findOrFail(person.candidateId, { client: trx }), sender)
    }
    return next.length
  })
}

/** Null when they start with the project. */
function checkTerms(project: Project, terms: OfferTerms) {
  const startsOn =
    terms.startsOn === undefined ? defaultStart(project.period, terms.answerBy) : terms.startsOn
  const problem = offerTermsProblem(
    project.period,
    { answerBy: terms.answerBy, startsOn },
    new Date()
  )
  if (problem) throw new ProjectRefused(problem.message, problem.field)
  return startsOn === project.startsOn ? null : startsOn
}

async function sendOffer(
  person: ProjectPerson,
  user: User,
  sender: {
    project: Project
    company: Company
    actor: User
    terms: { answerBy: string; startsOn: string | null }
    trx: TransactionClientContract
  }
) {
  const { project, company, actor, terms, trx } = sender
  person.merge({
    startsOn: terms.startsOn,
    expiresAt: DateTime.fromJSDate(endOfDay(terms.answerBy)),
    offers: person.offers + 1,
    offeredById: actor.id,
  })
  await setStatus(person, 'offered', trx, { actor })
  await mail.sendLater(new ProjectOfferNotification({ person, user, project, company }), {
    client: trx,
  })
}

/** Those who wait, in order. One who has an offer from the list is not in it. */
async function waitingList(projectId: number, trx: TransactionClientContract) {
  return ProjectPerson.query({ client: trx })
    .where('project_id', projectId)
    .where('status', 'waiting')
    .orderBy('position')
    .orderBy('id')
}

/** Moves somebody on the waiting list to another position, counted from 1. */
export async function moveOnList(
  project: Project,
  actor: User,
  personId: number,
  to: number,
  reason: string
) {
  return db.transaction(async (trx) => {
    await lockProject(project.id, trx)
    const list = await waitingList(project.id, trx)
    const person = list.find((other) => other.id === personId)
    if (!person) throw new ProjectRefused(CHANGED)
    const from = list.indexOf(person) + 1
    const next = moveTo(list, person, to)
    const reached = next.indexOf(person) + 1
    if (reached === from) return { from, to: reached }

    // Whoever has an offer from the list keeps the position they had, among
    // the others: their number stays, and the waiting share out theirs.
    const numbers = list.map((other) => other.position!)
    for (const [index, other] of next.entries()) {
      if (other.position === numbers[index]) continue
      other.position = numbers[index]
      await other.save()
    }
    await writeDown(person, 'moved', trx, { actor, reason, from, to: reached })
    return { from, to: reached }
  })
}

/**
 * The company takes people out: of a place, an offer or the waiting list. They
 * are told by email, and read the reason on their page.
 */
export async function takeOut(project: Project, actor: User, personIds: number[], reason: string) {
  return db.transaction(async (trx) => {
    const locked = await lockProject(project.id, trx)
    const people = await ProjectPerson.query({ client: trx })
      .where('project_id', project.id)
      .whereIn('id', personIds)
      .whereIn('status', ['placed', 'offered', 'waiting'])
      .orderBy('id')
    if (!people.length) throw new ProjectRefused('They are not in the project any more.')
    const told = []
    for (const person of people) {
      const news = endOfPlace(person)
      await setStatus(person, 'removed', trx, { actor, reason })
      told.push({ person, news })
    }
    await tellPeople(told, locked, trx)
    return people.length
  })
}

/** What somebody loses when they are taken out now. */
function endOfPlace(person: ProjectPerson): ProjectNews {
  if (person.status === 'placed') return 'place_ended'
  return person.status === 'waiting' ? 'list_ended' : 'offer_ended'
}

/**
 * Nobody else comes in: open offers and the waiting list end, and these
 * people are told. Whoever has a place keeps it.
 */
export async function closeProject(project: Project, actor: User | null) {
  await db.transaction((trx) => closeIn(project.id, actor, trx))
}

async function closeIn(projectId: number, actor: User | null, trx: TransactionClientContract) {
  const project = await lockProject(projectId, trx)
  if (project.closedAt) return
  project.closedAt = DateTime.now()
  await project.save()
  const people = await ProjectPerson.query({ client: trx })
    .where('project_id', project.id)
    .whereIn('status', ['offered', 'waiting'])
    .orderBy('id')
  for (const person of people) {
    await setStatus(person, 'removed', trx, {
      actor: actor ?? undefined,
      reason: 'The project was closed.',
    })
  }
  await tellPeople(
    people.map((person) => ({ person, news: 'project_closed' as const })),
    project,
    trx
  )
}

/* ------------------------------------------------------- what the person does */

/** The place of this candidate, with the project. 404 for everyone else's. */
export function findPlace(userId: number, id: unknown, trx?: TransactionClientContract) {
  return ProjectPerson.query({ client: trx })
    .where('id', Number(id) || 0)
    .where('candidate_id', userId)
    .preload('project', (project) => project.preload('company'))
    .firstOrFail()
}

/**
 * What the person has read when they say yes. When the project or the offer
 * is another by then, they get to read it first.
 */
export function offerStamp(person: ProjectPerson, project: Project) {
  return `${project.revision}.${person.offers}`
}

const OVER: Partial<Record<PlaceStatus, string>> = {
  declined: 'You said no to this already.',
  ended: 'The time to answer is over.',
  left: 'You have left this project.',
  removed: 'The company has taken this offer back.',
}

/** The person's row, with the user, the project and it locked in this order. */
async function change<T>(
  user: User,
  id: number,
  work: (
    person: ProjectPerson,
    project: Project,
    trx: TransactionClientContract
  ) => Promise<T | ProjectRefused>
): Promise<T> {
  const result = await db.transaction(async (trx) => {
    await trx.from('users').where('id', user.id).forUpdate().select('id')
    const { projectId } = await findPlace(user.id, id, trx)
    const project = await lockProject(projectId, trx)
    return work(await findPlace(user.id, id, trx), project, trx)
  })
  // Thrown only now, so that an offer that has just run out stays ended.
  if (result instanceof ProjectRefused) throw result
  return result
}

/**
 * A yes. It takes a place if there is one at this moment, and otherwise leads
 * to the waiting list; the answer says which of the two.
 */
export async function acceptPlace(user: User, id: number, stamp: string) {
  return change(user, id, async (person, project, trx) => {
    // The second of two clicks.
    if (person.status === 'placed' || person.status === 'waiting') {
      return person.status as 'placed' | 'waiting'
    }
    if (person.status !== 'offered') return new ProjectRefused(OVER[person.status]!)
    const { company } = person.project
    if (company.isSuspended) {
      return new ProjectRefused(
        `${company.name} is suspended on this site at the moment, so you cannot say yes now.`
      )
    }
    if (project.state !== 'open') return new ProjectRefused('The project takes nobody any more.')
    if (stamp !== offerStamp(person, project)) {
      return new ProjectRefused(
        'The company has changed the project since you opened this page. Please read it again before you answer.'
      )
    }

    const counts = await countsOf(project, trx)
    if (openPlaces(counts) > 0) {
      await setStatus(person, 'placed', trx)
      if (openPlaces(counts) === 1) await tellTeam(project, 'full', trx)
      return 'placed' as const
    }
    // Who comes from the list goes back to where they were.
    person.position ??= await endOfList(project.id, trx)
    await setStatus(person, 'waiting', trx)
    return 'waiting' as const
  })
}

async function endOfList(projectId: number, trx: TransactionClientContract) {
  const row = await trx
    .from('project_people')
    .where('project_id', projectId)
    .max('position as last')
    .first()
  return Number(row?.last ?? 0) + 1
}

export async function declinePlace(user: User, id: number) {
  await change(user, id, async (person, _, trx) => {
    if (person.status === 'declined') return
    if (person.status !== 'offered') {
      return new ProjectRefused(
        OVER[person.status] ?? 'You said yes to this already. You can still leave.'
      )
    }
    await setStatus(person, 'declined', trx)
  })
}

/** Gives up a place or a spot on the waiting list. Answers which. */
export async function leaveProject(user: User, id: number) {
  return change(user, id, async (person, project, trx) => {
    const had = person.status
    if (had === 'left') return null
    if (had !== 'placed' && had !== 'waiting') {
      return new ProjectRefused(OVER[had] ?? 'You have no place in this project.')
    }
    await setStatus(person, 'left', trx)
    if (had === 'placed' && project.state === 'open') await tellTeam(project, 'place_open', trx)
    return had
  })
}

/* ------------------------------------------- what happens around the project */

/**
 * Ends open offers and spots on the waiting list that rest on something that
 * is over. A place stays: it was agreed on, and only the person or the
 * company gives it up, each on the project's own pages.
 */
async function endWhatRestsOn(
  column: 'application_id' | 'candidate_id',
  id: number,
  to: { offered: PlaceStatus; waiting: PlaceStatus | null },
  trx: TransactionClientContract,
  only: (person: ProjectPerson) => boolean = () => true
) {
  const find = () =>
    ProjectPerson.query({ client: trx })
      .where(column, id)
      .whereIn('status', ['offered', 'waiting'])
      .orderBy('project_id')
      .orderBy('id')
  // Projects in the order of their ids; their people are read again after.
  const before = await find()
  const projects = new Set(before.filter(only).map((person) => person.projectId))
  for (const projectId of projects) await lockProject(projectId, trx)
  if (!projects.size) return
  const people = await find()
  for (const person of people.filter(only)) {
    const status = person.status === 'offered' ? to.offered : to.waiting
    if (status) await setStatus(person, status, trx)
  }
}

/** After the team moved an application, in its transaction. */
export async function placesAfterMove(
  applicationId: number,
  to: string,
  trx: TransactionClientContract
) {
  // They get the email about the rejection, which says enough.
  if (to !== 'rejected') return
  await endWhatRestsOn(
    'application_id',
    applicationId,
    { offered: 'removed', waiting: 'removed' },
    trx
  )
}

/** After the candidate withdrew an application, in its transaction. */
export async function placesAfterWithdrawal(applicationId: number, trx: TransactionClientContract) {
  await endWhatRestsOn('application_id', applicationId, { offered: 'ended', waiting: 'left' }, trx)
}

/**
 * After somebody switched the talent pool off or hides from a company: offers
 * that rest on a contact request get no answer, like contact requests. The
 * same for both, or the company could tell them apart.
 */
export async function placesAfterHiding(
  userId: number,
  isVisibleTo: (company: Company) => Promise<boolean>,
  trx: TransactionClientContract
) {
  const open = await ProjectPerson.query({ client: trx })
    .where('candidate_id', userId)
    .where('status', 'offered')
    .whereNotNull('contact_request_id')
    .preload('project', (project) => project.preload('company'))
  const hidden = new Set<number>()
  for (const { id, project } of open) {
    if (!(await isVisibleTo(project.company))) hidden.add(id)
  }
  if (!hidden.size) return
  await endWhatRestsOn('candidate_id', userId, { offered: 'ended', waiting: null }, trx, (person) =>
    hidden.has(person.id)
  )
}

/**
 * For deleting an account: nothing about the person stays, only a line
 * without a name where a place opened. The user and their applications are
 * locked already.
 */
export async function forgetPlacesOf(userId: number, trx: TransactionClientContract) {
  const mine = () =>
    ProjectPerson.query({ client: trx }).where('candidate_id', userId).orderBy('project_id')
  for (const { projectId } of await mine()) {
    const project = await lockProject(projectId, trx)
    const person = await mine().where('project_id', projectId).firstOrFail()
    const had = person.status
    await person.delete()
    if (had !== 'placed') continue
    await ProjectEvent.create({ projectId, kind: 'deleted' }, { client: trx })
    if (project.state === 'open') await tellTeam(project, 'place_open', trx)
  }
}

/** When nobody is left in a company to answer. */
export async function closeProjectsOf(companyId: number, trx: TransactionClientContract) {
  const projects = await Project.query({ client: trx })
    .where('company_id', companyId)
    .whereNull('closed_at')
    .orderBy('id')
  for (const { id } of projects) await closeIn(id, null, trx)
}

/** Ends the offers nobody answered in time; the scheduler calls it. */
export async function endOldOffers(now = new Date()) {
  const due = await db
    .from('project_people')
    .where('status', 'offered')
    .where('expires_at', '<=', now)
    .distinct('project_id')
  let ended = 0
  for (const { project_id: id } of due) {
    const ending = db.transaction(async (trx) => {
      const found = await Project.query({ client: trx }).where('id', id).forUpdate().first()
      return found ? endOverdueIn(found.id, trx) : 0
    })
    ended += await ending.catch((error) => {
      logger.error({ err: error, project: id }, 'could not end the offers of a project')
      return 0
    })
  }
  return ended
}
