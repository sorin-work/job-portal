import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import CompanyMember, { type MemberRole } from '#models/company_member'
import type User from '#models/user'
import type { TeamMail } from '#domain/house'

/**
 * Who works for a company. For most companies those are the rows in
 * company_members. The house company also has every admin, as an owner and
 * without a row: becoming or no longer being an admin is all it takes. Ask
 * here instead of reading company_members.
 */

export type CompanyPerson = {
  id: number
  email: string
  fullName: string
  role: MemberRole
  isAdmin: boolean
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
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role ?? 'owner',
    isAdmin: row.account === 'admin',
  }))
}

/** What a piece of news to a company is about, if it is about one of these. */
export type NewsAbout = { applicationId: number } | { jobId: number } | { projectId: number }

/**
 * Who in a company gets a piece of news, by email and at the bell: both ask
 * here, and the bell asks again whenever it is opened. So this is the one place
 * to say that somebody may not see an application or an advert.
 *
 * Admins can turn off what they do not want to hear about the house company;
 * when that leaves nobody, all of them get it, so that no application waits
 * unseen. How the news arrives, as an email or only at the bell, is decided
 * later, in the mail queue.
 */
export async function mailAddressesOf(
  companyId: number,
  topic: TeamMail,
  options: { ownersOnly?: boolean; about?: NewsAbout; trx?: TransactionClientContract } = {}
): Promise<string[]> {
  const everybody = await peopleOf(companyId, options.trx)
  const people = everybody.filter((person) => !options.ownersOnly || person.role === 'owner')
  const mutes = people.some((person) => person.isAdmin)
    ? await (options.trx ?? db).from('house_mail_mutes').where('topic', topic).select('user_id')
    : []
  const muted = new Set(mutes.map((row) => row.user_id as number))
  const wanting = people.filter((person) => !person.isAdmin || !muted.has(person.id))
  return (wanting.length ? wanting : people).map((person) => person.email)
}

/**
 * What somebody may do in a company. `id` is their row in company_members,
 * and null for an admin in the house company, who has none.
 */
export type Seat = { id: number | null; role: MemberRole; readonly isOwner: boolean }

const ADMIN_SEAT: Seat = Object.freeze({ id: null, role: 'owner', isOwner: true })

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
  return membership && { company: membership.company, membership }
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
