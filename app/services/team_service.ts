import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Application from '#models/application'
import CompanyInvitation from '#models/company_invitation'
import CompanyMember from '#models/company_member'
import Job from '#models/job'
import { ROLE_REACH, roleMay, type Reach, type TeamRole } from '#domain/team_rights'
import { peopleOf, reaching, type CompanyPerson } from '#services/company_people'
import type { About } from '#services/team_scope'

/**
 * Changing who is on a team and what is given to whom. The caller writes the
 * audit log, and calls releaseAbsentPeople() afterwards, which takes people out
 * of the talks they cannot open any more.
 */

/** Something that cannot be done; the message is for the person who tried. */
export class TeamRefused extends Error {}

export function findMember(companyId: number, id: unknown, trx?: TransactionClientContract) {
  return CompanyMember.query({ client: trx })
    .where('company_id', companyId)
    .where('id', Number(id) || 0)
    .preload('user')
    .firstOrFail()
}

/**
 * Whether the company would be without anybody who can manage the team if this
 * person left or got another role. Locks those who can, so that two of them
 * cannot step down at the same moment. The house company always has its admins.
 */
export async function isLastManager(
  company: { id: number; isHouse: boolean },
  memberId: number,
  trx: TransactionClientContract
) {
  if (company.isHouse) return false
  // Not FOR UPDATE: that would hold up, and could deadlock with, a talk that is
  // giving one of them an applicant.
  const { rows } = (await trx.rawQuery(
    'SELECT id, role FROM company_members WHERE company_id = ? ORDER BY id FOR NO KEY UPDATE',
    [company.id]
  )) as { rows: Array<{ id: number; role: TeamRole }> }
  const managers = rows.filter(({ role }) => roleMay(role, 'team.manage'))
  return managers.length > 0 && managers.every(({ id }) => id === memberId)
}

/**
 * Another role, with the adverts that go with it. What was given for the role
 * before is gone. An exception are the talks ahead: whoever becomes an
 * interviewer keeps the applicants they have one with, or somebody would sit
 * there alone.
 */
export async function changeRole(
  company: { id: number; isHouse: boolean },
  memberId: unknown,
  role: TeamRole,
  adverts: number[]
) {
  return db.transaction(async (trx) => {
    const before = await findMember(company.id, memberId, trx)
    if (!roleMay(role, 'team.manage') && (await isLastManager(company, before.id, trx))) {
      throw new TeamRefused('A company needs at least one owner. Make someone else owner first.')
    }
    // Read again: the lock may have waited for somebody else's change.
    const member = await findMember(company.id, memberId, trx)
    const from = member.role
    await member.merge({ role }).save()
    if (role !== from) {
      await trx.from('company_member_adverts').where('member_id', member.id).delete()
      await setApplicants(
        member,
        ROLE_REACH[role] === 'applicants' ? await talksAhead(member, trx) : [],
        trx
      )
      if (roleMay(from, 'team.manage')) await withdrawInvitationsOf(member, trx)
    }
    const given =
      ROLE_REACH[role] === 'adverts' ? await setAdverts(member, company.id, adverts, trx) : 0
    return { member, from, given }
  })
}

/** Exactly these adverts of the company. Others among the ids are left out. */
async function setAdverts(
  member: CompanyMember,
  companyId: number,
  ids: number[],
  trx: TransactionClientContract
) {
  const own = await Job.query({ client: trx })
    .where('company_id', companyId)
    .whereIn('id', ids)
    .select('id')
  await trx.from('company_member_adverts').where('member_id', member.id).delete()
  await insertRows(
    'company_member_adverts',
    own.map((job) => ({ member_id: member.id, job_id: job.id })),
    trx
  )
  return own.length
}

async function setApplicants(member: CompanyMember, ids: number[], trx: TransactionClientContract) {
  await trx.from('company_member_applicants').where('member_id', member.id).delete()
  await insertRows(
    'company_member_applicants',
    ids.map((id) => ({ member_id: member.id, application_id: id })),
    trx
  )
}

/**
 * The applications they have a talk with ahead for. Locks them: somebody who
 * deletes their account locks the application first and what hangs on it after.
 */
async function talksAhead(member: CompanyMember, trx: TransactionClientContract) {
  const { rows } = await trx.rawQuery(
    `SELECT applications.id
     FROM applications
     JOIN jobs ON jobs.id = applications.job_id AND jobs.company_id = :company
     WHERE EXISTS (
       SELECT 1 FROM talks
       JOIN talk_people ON talk_people.talk_id = talks.id AND talk_people.user_id = :user
       LEFT JOIN talk_slots ON talk_slots.id = talks.slot_id
       WHERE talks.application_id = applications.id
         AND (talks.status = 'open' OR (talks.status = 'booked' AND talk_slots.ends_at > :now))
     )
     ORDER BY applications.id
     FOR KEY SHARE OF applications`,
    { user: member.userId, company: member.companyId, now: new Date() }
  )
  return (rows as Array<{ id: number }>).map(({ id }) => id)
}

/** Out of the company. What was given goes with the row. */
export async function removeMember(
  company: { id: number; isHouse: boolean },
  memberId: number,
  options: { byThemselves: boolean }
) {
  return db.transaction(async (trx) => {
    const last = await isLastManager(company, memberId, trx)
    const others = await CompanyMember.query({ client: trx })
      .where('company_id', company.id)
      .whereNot('id', memberId)
    if (last && others.length > 0) {
      throw new TeamRefused(
        options.byThemselves
          ? 'You are the only owner. Make someone else owner before you leave.'
          : 'A company needs at least one owner. Make someone else owner first.'
      )
    }
    const member = await findMember(company.id, memberId, trx)
    if (!options.byThemselves) await withdrawInvitationsOf(member, trx)
    await member.delete()
    return { member, nobodyLeft: others.length === 0 }
  })
}

/**
 * Whoever is not trusted with the team any more must not come back through an
 * invitation they sent before, to an address of their own.
 */
async function withdrawInvitationsOf(member: CompanyMember, trx: TransactionClientContract) {
  await CompanyInvitation.query({ client: trx })
    .where('company_id', member.companyId)
    .where('invited_by_id', member.userId)
    .whereNull('accepted_at')
    .delete()
}

/* ------------------------------------------------- the adverts of a manager */

/** Everybody who can be given an advert, and who has it. */
export function managersOf(companyId: number, jobId: number) {
  return givable(companyId, 'adverts', { jobId })
}

export async function setManagers(companyId: number, jobId: number, memberIds: number[]) {
  return db.transaction(async (trx) => {
    const able = await peopleOf(companyId, trx)
    return setGiven(
      { table: 'company_member_adverts', column: 'job_id', id: jobId },
      able.filter(({ seat }) => seat.reach === 'adverts'),
      memberIds,
      trx
    )
  })
}

/* ------------------------------------------- the applicants of an interviewer */

/** Everybody who can be given an applicant, and who has them. */
export function interviewersOf(companyId: number, applicationId: number) {
  return givable(companyId, 'applicants', { applicationId })
}

export async function setInterviewers(
  companyId: number,
  applicationId: number,
  memberIds: number[]
) {
  return db.transaction(async (trx) => {
    const able = await peopleOf(companyId, trx)
    return setGiven(
      { table: 'company_member_applicants', column: 'application_id', id: applicationId },
      able.filter(({ seat }) => seat.reach === 'applicants'),
      memberIds,
      trx
    )
  })
}

/** Whoever can open the applicant, and interviewers, who are given them by being chosen. */
export async function whoMayTakePart(application: Application, trx?: TransactionClientContract) {
  const people = await peopleOf(application.job.companyId, trx)
  const able = await reaching(people, { applicationId: application.id }, trx)
  return people.filter((person) => able.includes(person) || person.seat.reach === 'applicants')
}

/** To the interviewers among these people who do not have the applicant yet. */
export async function giveApplicant(
  applicationId: number,
  people: CompanyPerson[],
  trx: TransactionClientContract
) {
  await insertRows(
    'company_member_applicants',
    people
      .filter(({ seat }) => seat.reach === 'applicants')
      .map(({ seat }) => ({ member_id: seat.id, application_id: applicationId })),
    trx
  )
}

/* ------------------------------------------------------------------- shared */

async function givable(companyId: number, reach: Reach, about: About) {
  const everybody = await peopleOf(companyId)
  const people = everybody.filter(({ seat }) => seat.reach === reach)
  const having = await reaching(people, about)
  return people.map((person) => ({
    id: person.seat.id!,
    name: person.fullName,
    chosen: having.includes(person),
  }))
}

type GivenTable = 'company_member_adverts' | 'company_member_applicants'

/** Gives it to exactly the chosen ones of these people. Says who got it and who lost it. */
async function setGiven(
  what: { table: GivenTable; column: 'job_id' | 'application_id'; id: number },
  able: CompanyPerson[],
  memberIds: number[],
  trx: TransactionClientContract
) {
  const chosen = able.filter(({ seat }) => memberIds.includes(seat.id!))
  // Adding first: it locks the application before the rows that hang on it.
  const added = await insertRows(
    what.table,
    chosen.map(({ seat }) => ({ member_id: seat.id, [what.column]: what.id })),
    trx
  )
  const taken: Array<{ member_id: number }> = await trx
    .from(what.table)
    .where(what.column, what.id)
    .whereNotIn(
      'member_id',
      chosen.map(({ seat }) => seat.id!)
    )
    .delete(['member_id'])
  const emails = (ids: number[]) =>
    able.flatMap(({ seat, email }) => (ids.includes(seat.id!) ? [email] : [])).join(', ')
  return {
    added: emails(added),
    taken: emails(taken.map((row) => row.member_id)),
  }
}

/** The members who did not have it yet. */
async function insertRows(
  table: GivenTable,
  rows: Array<Record<string, number | null>>,
  trx: TransactionClientContract
): Promise<number[]> {
  if (!rows.length) return []
  const inserted = await trx
    .knexQuery()
    .table(table)
    .insert(rows)
    .onConflict()
    .ignore()
    .returning('member_id')
  return inserted.map((row) => row.member_id as number)
}
