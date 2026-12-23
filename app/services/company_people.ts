import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import CompanyMember from '#models/company_member'
import type User from '#models/user'
import type { TeamMail } from '#domain/house'
import {
  MAIL_RIGHTS,
  ROLE_REACH,
  roleMay,
  type Reach,
  type TeamRight,
  type TeamRole,
} from '#domain/team_rights'
import { applicantsOf, onlyAdverts, whoReaches, type About } from '#services/team_scope'

/**
 * Who works for a company. For most companies those are the rows in
 * company_members. The house company also has every admin, as an owner and
 * without a row: becoming or no longer being an admin is all it takes. Ask
 * here instead of reading company_members.
 */

/**
 * What somebody may do in a company, and how far they see. Not what their role
 * is called: whoever wants to know if something is allowed asks for the right.
 * `id` is their row in company_members, and null for an admin in the house
 * company, who has none.
 */
export type Seat = {
  readonly id: number | null
  readonly reach: Reach
  may(right: TeamRight): boolean
}

function seatWith(id: number | null, role: TeamRole): Seat {
  return Object.freeze({
    id,
    reach: ROLE_REACH[role],
    may: (right: TeamRight) => roleMay(role, right),
  })
}

export type CompanyPerson = {
  id: number
  email: string
  fullName: string
  role: TeamRole
  isAdmin: boolean
  seat: Seat
}

export async function peopleOf(
  companyId: number,
  trx?: TransactionClientContract
): Promise<CompanyPerson[]> {
  const rows = await (trx ?? db)
    .from('users')
    .leftJoin('company_members as m', (join) =>
      join.on('m.user_id', 'users.id').andOnVal('m.company_id', companyId)
    )
    .where((q) =>
      q
        .whereNotNull('m.id')
        .orWhere((admin) =>
          admin
            .where('users.role', 'admin')
            .whereExists((house) =>
              house.from('companies').where({ id: companyId, is_house: true })
            )
        )
    )
    .orderBy('users.id')
    .select('users.id', 'users.email', 'users.full_name', 'users.role as account', 'm.role')
    .select('m.id as member_id')
  return rows.map((row) => {
    const role: TeamRole = row.role ?? 'owner'
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role,
      isAdmin: row.account === 'admin',
      seat: seatWith(row.member_id, role),
    }
  })
}

/** Of these people the ones who reach an advert or an application. */
export async function reaching(
  people: CompanyPerson[],
  about: About,
  trx?: TransactionClientContract
): Promise<CompanyPerson[]> {
  const seats = new Set(
    await whoReaches(
      people.map(({ seat }) => seat),
      about,
      trx
    )
  )
  return people.filter(({ seat }) => seats.has(seat))
}

/** Everybody with this right over the whole company. */
export async function peopleWith(
  right: TeamRight,
  companyId: number,
  trx?: TransactionClientContract
) {
  const people = await peopleOf(companyId, trx)
  return people.filter(({ seat }) => seat.reach === 'company' && seat.may(right))
}

/**
 * Who in a company gets a piece of news, by email and at the bell: those who
 * have the right to deal with it and can open the advert or the applicant it is
 * `about`. That has to be said, so that nobody hears of an applicant they do not
 * see. The bell asks again whenever it is opened. `needs` is for news that asks
 * for more than its topic does.
 *
 * Admins can turn off what they do not want to hear about the house company;
 * when that leaves nobody, all of them get it, so that no application waits
 * unseen. When nobody has the right, the owners get it. How the news arrives, as
 * an email or only at the bell, is decided later, in the mail queue.
 */
export async function mailAddressesOf(
  companyId: number,
  topic: TeamMail,
  about: About,
  options: { needs?: TeamRight; trx?: TransactionClientContract } = {}
): Promise<string[]> {
  const everybody = await peopleOf(companyId, options.trx)
  const right = options.needs ?? MAIL_RIGHTS[topic]
  const entitled = everybody.filter(({ seat }) => seat.may(right))
  const reached = await reaching(entitled, about, options.trx)
  const people = reached.length ? reached : everybody.filter(({ seat }) => seat.may('team.manage'))
  const mutes = people.some((person) => person.isAdmin)
    ? await (options.trx ?? db).from('house_mail_mutes').where('topic', topic).select('user_id')
    : []
  const muted = new Set(mutes.map((row) => row.user_id as number))
  const wanting = people.filter((person) => !person.isAdmin || !muted.has(person.id))
  return (wanting.length ? wanting : people).map((person) => person.email)
}

const ADMIN_SEAT: Seat = seatWith(null, 'owner')

export function houseCompany() {
  return Company.query().where('is_house', true).first()
}

/**
 * The company somebody works for in the employer area. An admin works for
 * the house company and for no other, whatever rows the account has from
 * before it became one.
 */
export async function seatOf(user: User): Promise<{ company: Company; membership: Seat } | null> {
  if (user.isAdmin) {
    const company = await houseCompany()
    return company && { company, membership: ADMIN_SEAT }
  }
  if (!user.isEmployer) return null
  const membership = await CompanyMember.query()
    .where('user_id', user.id)
    .preload('company')
    .first()
  return (
    membership && {
      company: membership.company,
      membership: seatWith(membership.id, membership.role),
    }
  )
}

export async function worksFor(user: User, companyId: number) {
  const seat = await seatOf(user)
  return seat?.company.id === companyId
}

/** For whom each of these accounts works now. Whoever works for nobody is missing. */
export async function companiesOf(userIds: number[]): Promise<Map<number, number>> {
  const rows = await db
    .from('users')
    .whereIn('users.id', userIds)
    .joinRaw('JOIN companies ON ' + worksForSql('users.id', 'companies.id'))
    .select('users.id as user_id', 'companies.id as company_id')
  return new Map(rows.map((row) => [row.user_id, row.company_id]))
}

/** The rule of `seatOf` as a condition, for queries over many rows. Takes names of columns. */
export function worksForSql(user: string, company: string) {
  return `(
    EXISTS (SELECT 1 FROM users AS person JOIN company_members AS seat ON seat.user_id = person.id
            WHERE person.id = ${user} AND person.role = 'employer' AND seat.company_id = ${company})
    OR EXISTS (SELECT 1 FROM users AS person, companies AS house
               WHERE person.id = ${user} AND person.role = 'admin'
                 AND house.id = ${company} AND house.is_house))`
}

/** `worksFor` with a right, for what belongs to the company as a whole. */
export async function mayFor(user: User, right: TeamRight, companyId: number) {
  const seat = await seatOf(user)
  return seat?.company.id === companyId && seat.membership.may(right)
}

/**
 * Whether somebody may open an application of whatever company, for the pages
 * outside the employer area: files and recordings. Asked at every request,
 * so a link from before stops working with the right.
 */
export async function mayOpenApplication(user: User, right: TeamRight, applicationId: number) {
  const team = await seatOf(user)
  if (!team?.membership.may(right)) return false
  return (await applicantsOf(team).where('applications.id', applicationId).first()) !== null
}

/** The same for an advert, such as a draft on its public address. */
export async function mayOpenAdvert(
  user: User,
  right: TeamRight,
  job: { id: number; companyId: number }
) {
  const team = await seatOf(user)
  if (team?.company.id !== job.companyId || !team.membership.may(right)) return false
  return (await onlyAdverts(db.from('jobs').where('id', job.id), team, 'id').first()) !== null
}
