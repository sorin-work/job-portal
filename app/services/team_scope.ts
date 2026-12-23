import db from '@adonisjs/lucid/services/db'
import type { ChainableContract } from '@adonisjs/lucid/types/querybuilder'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import Job from '#models/job'
import type Company from '#models/company'
import type { Seat } from '#services/company_people'

/**
 * Which adverts and which applicants of the company somebody reaches. Every
 * query for the team starts with one of these functions or goes through
 * `onlyAdverts` or `onlyApplicants`: lists, counts, files and single pages
 * alike. So what is hidden looks exactly like what does not exist.
 *
 * Somebody who sees the whole company has the same queries as ever. A hiring
 * manager reaches the adverts in company_member_adverts with everybody who
 * applied to them, an interviewer the applications in
 * company_member_applicants and no advert.
 */

/** Who asks. The context of a request in the employer area is one. */
export type Team = { company: Pick<Company, 'id'>; membership: Seat }

/** Leaves the adverts this person reaches. `column` has the id of an advert. */
export function onlyAdverts<Query extends ChainableContract>(
  query: Query,
  { membership }: Pick<Team, 'membership'>,
  column = 'jobs.id'
): Query {
  if (membership.reach === 'company') return query
  if (membership.reach === 'adverts') return query.whereIn(column, given('adverts', membership))
  return query.whereRaw('false')
}

/** Leaves the applications this person reaches. */
export function onlyApplicants<Query extends ChainableContract>(
  query: Query,
  { membership }: Pick<Team, 'membership'>,
  columns: { id: string; jobId: string } = { id: 'applications.id', jobId: 'applications.job_id' }
): Query {
  if (membership.reach === 'applicants') {
    return query.whereIn(columns.id, given('applicants', membership))
  }
  return onlyAdverts(query, { membership }, columns.jobId)
}

/** A seat without a row has been given nothing. */
function given(what: 'adverts' | 'applicants', { id }: Seat) {
  return db
    .from(`company_member_${what}`)
    .where('member_id', id ?? 0)
    .select(what === 'adverts' ? 'job_id' : 'application_id')
}

/* ---------------------------------------------------------------- starting */

/** The adverts of the company that this person reaches. */
export function advertsOf(team: Team, trx?: TransactionClientContract) {
  return onlyAdverts(Job.query({ client: trx }).where('jobs.company_id', team.company.id), team)
}

/** The applications to the company that this person reaches. */
export function applicantsOf(team: Team, trx?: TransactionClientContract) {
  return onlyApplicants(
    Application.query({ client: trx }).whereHas('job', (job) =>
      job.where('jobs.company_id', team.company.id)
    ),
    team
  )
}

/**
 * 404 for an advert of another company and for one that somebody else on the
 * team has: neither is told to exist.
 */
export function findAdvert(team: Team, id: unknown) {
  return advertsOf(team)
    .where('jobs.id', Number(id) || 0)
    .firstOrFail()
}

/** The same for an application. Loads its advert. */
export function findApplication(team: Team, id: unknown) {
  return applicantsOf(team)
    .where('applications.id', Number(id) || 0)
    .preload('job')
    .firstOrFail()
}

/* ------------------------------------------------------- the other way round */

/** What an email is about, or `company` when it is about no advert in particular. */
export type About = { jobId: number } | { applicationId: number } | 'company'

type Member = Pick<Seat, 'id' | 'reach'>

/** Of these people the ones who reach it. */
export async function whoReaches<Person extends Member>(
  people: Person[],
  about: About,
  trx?: TransactionClientContract
): Promise<Person[]> {
  const narrow = people.filter((person) => person.reach !== 'company')
  if (!narrow.length) return people
  const members = new Set<number | null>()
  if (about !== 'company') {
    const client = trx ?? db
    const ids = (reach: Seat['reach']) =>
      narrow.flatMap(({ id, reach: theirs }) => (theirs === reach && id !== null ? [id] : []))
    const adverts = client.from('company_member_adverts').whereIn('member_id', ids('adverts'))
    if ('jobId' in about) adverts.where('job_id', about.jobId)
    else {
      adverts.whereIn('job_id', (q) =>
        q.from('applications').where('id', about.applicationId).select('job_id')
      )
    }
    const rows = await adverts.select('member_id')
    if ('applicationId' in about) {
      rows.push(
        ...(await client
          .from('company_member_applicants')
          .whereIn('member_id', ids('applicants'))
          .where('application_id', about.applicationId)
          .select('member_id'))
      )
    }
    for (const row of rows) members.add(row.member_id)
  }
  return people.filter((person) => person.reach === 'company' || members.has(person.id))
}
