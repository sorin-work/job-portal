import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type Application from '#models/application'
import type Company from '#models/company'
import CompanyLabel from '#models/company_label'
import type User from '#models/user'
import { CONTACT_STAGE, LABEL_LIMITS, labelKey } from '#domain/labels'
import { STAGES, type Stage } from '#domain/pipeline'
import type { Seat } from '#services/company_people'
import { requestsOf } from '#services/contact_request_service'
import { remove } from '#services/label_removal'
import { visibleTo } from '#services/talent_service'
import { applicantsOf } from '#services/team_scope'

/**
 * Labels of a company on people it knows: applicants, and contacts from the
 * talent pool who said yes and whom the company still finds there.
 *
 * Everything that is read here starts from `reachedBy`. A hiring manager gets
 * a label only through somebody they reach, with a count of those. What a
 * colleague wrote about anybody else does not show, not even as a name in a
 * list of suggestions.
 *
 * No model, webhook, export or page for candidates reads labels, and
 * tests/functional/labels.spec.ts has the list of files that may.
 */

/** For whoever asks; the context of a request in the employer area is one. */
export type LabelTeam = { company: Pick<Company, 'id' | 'name' | 'slug'>; membership: Seat }

/** A sentence for the person who clicked. The field is there if another name would help. */
export class LabelRefused extends Error {
  constructor(
    message: string,
    readonly field: 'name' | null = null
  ) {
    super(message)
  }
}

export type LabelName = { id: number; name: string }

/* ----------------------------------------------------------------- reading */

/** Applications that can have a label: nobody took them back or deleted the account. */
export function labelledApplicants(team: LabelTeam, trx?: TransactionClientContract) {
  return applicantsOf(team, trx)
    .whereNot('applications.status', 'withdrawn')
    .whereNull('applications.anonymised_at')
}

/**
 * Contacts with a name, as long as the company finds them in the pool. A yes to
 * an invitation is an application and has its labels there.
 */
export function labelledContacts(team: LabelTeam, trx?: TransactionClientContract) {
  return requestsOf(team, trx)
    .where('contact_requests.status', 'accepted')
    .whereNull('contact_requests.application_id')
    .whereIn(
      'contact_requests.candidate_id',
      visibleTo(team.company, trx).select('talent_profiles.user_id')
    )
}

/** Who has which label, of the people somebody reaches. */
function reachedBy(team: LabelTeam, trx?: TransactionClientContract) {
  return (trx ?? db).from('labelled_people').where((any) => {
    any
      .whereIn(
        'labelled_people.application_id',
        labelledApplicants(team, trx).select('applications.id')
      )
      .orWhereIn(
        'labelled_people.contact_request_id',
        labelledContacts(team, trx).select('contact_requests.id')
      )
  })
}

/**
 * The labels somebody knows of. A label that nobody has is there only for those
 * who see the whole company: for others it would say that it was on somebody.
 */
export function labelsOf(team: LabelTeam, trx?: TransactionClientContract) {
  const query = CompanyLabel.query({ client: trx }).where('company_id', team.company.id)
  if (team.membership.reach !== 'company') {
    query.whereIn('id', reachedBy(team, trx).select('labelled_people.label_id'))
  }
  return query.orderBy('key')
}

/** 404 for a label of another company and for one they do not know of. */
export function findLabel(team: LabelTeam, id: unknown) {
  return labelsOf(team).where('id', toId(id)).firstOrFail()
}

/** The labels with how many people have them, of those somebody reaches. */
export async function countedLabels(team: LabelTeam) {
  const labels = await labelsOf(team)
  const counts = await reachedBy(team)
    .groupBy('labelled_people.label_id')
    .select('labelled_people.label_id')
    .count('* as total')
  const byId = new Map(counts.map((row) => [row.label_id as number, Number(row.total)]))
  return labels.map(({ id, name }) => ({ id, name, people: byId.get(id) ?? 0 }))
}

/** `by` is null when the account of whoever put it on is gone. */
export type PutLabel = LabelName & { by: string | null; at: string }

/**
 * The labels of these applications or contacts, by their id. For records that
 * were found through what somebody reaches.
 */
export async function labelsOn(
  what: 'application_id' | 'contact_request_id',
  ids: number[]
): Promise<Map<number, PutLabel[]>> {
  const rows = ids.length
    ? await db
        .from('labelled_people')
        .join('company_labels', 'company_labels.id', 'labelled_people.label_id')
        .leftJoin('users', 'users.id', 'labelled_people.added_by_id')
        .whereIn(`labelled_people.${what}`, ids)
        .orderBy('company_labels.key')
        .select(
          `labelled_people.${what} as person`,
          'company_labels.id',
          'company_labels.name',
          'labelled_people.created_at',
          'users.full_name'
        )
    : []
  const found = new Map<number, PutLabel[]>()
  for (const row of rows) {
    const label = { id: row.id, name: row.name, by: row.full_name, at: isoOf(row.created_at) }
    found.set(row.person, [...(found.get(row.person) ?? []), label])
  }
  return found
}

/* ----------------------------------------------- in the list of applicants */

/** `gone` for a label that was deleted and for one they do not know of. */
export type LabelFilter = LabelName | 'gone' | null

/** The label in the address of a list. */
export async function parseLabelFilter(team: LabelTeam, value: unknown): Promise<LabelFilter> {
  if (value === undefined || value === null || value === '') return null
  const label = await labelsOf(team).where('id', toId(value)).first()
  return label ? { id: label.id, name: label.name } : 'gone'
}

/**
 * Without a join, so that it goes with every order and filter of the list.
 * Nobody has a label that is gone: showing everybody would look as if they had it.
 */
export function applyLabelFilter(
  query: ModelQueryBuilderContract<typeof Application>,
  filter: LabelFilter
) {
  if (filter === null) return query
  if (filter === 'gone') return query.whereRaw('false')
  return query.whereIn(
    'applications.id',
    db
      .from('labelled_people')
      .where('label_id', filter.id)
      .whereNotNull('application_id')
      .select('application_id')
  )
}

/** The labels that applicants of this advert have, to filter by. */
export async function labelsAt(team: LabelTeam, jobId: number): Promise<LabelName[]> {
  const labels = await labelsOf(team).whereIn(
    'id',
    db
      .from('labelled_people')
      .join('applications', 'applications.id', 'labelled_people.application_id')
      .where('applications.job_id', jobId)
      .select('labelled_people.label_id')
  )
  return labels.map(({ id, name }) => ({ id, name }))
}

/* ------------------------------------------------- the people of one label */

export type PeopleFilter = { stage: Stage | typeof CONTACT_STAGE | null; jobId: number | null }

export function parsePeopleFilter(input: { stage?: unknown; advert?: unknown }): PeopleFilter {
  const stages: string[] = [...STAGES, CONTACT_STAGE]
  return {
    stage: stages.includes(String(input.stage)) ? (input.stage as PeopleFilter['stage']) : null,
    jobId: toId(input.advert) || null,
  }
}

/** One page of everybody with a label, across adverts, the last one added first. */
export async function peopleWith(
  team: LabelTeam,
  labelId: number,
  filter: PeopleFilter,
  page: number,
  perPage = 50
) {
  const labelled = () =>
    reachedBy(team)
      .where('labelled_people.label_id', labelId)
      .leftJoin('applications', 'applications.id', 'labelled_people.application_id')
      .leftJoin('contact_requests', 'contact_requests.id', 'labelled_people.contact_request_id')
      .joinRaw(
        'join jobs on jobs.id = coalesce(applications.job_id, contact_requests.job_id)' as string
      )

  const query = labelled()
  if (filter.stage === CONTACT_STAGE) query.whereNotNull('labelled_people.contact_request_id')
  else if (filter.stage) query.where('applications.status', filter.stage)
  if (filter.jobId) query.where('jobs.id', filter.jobId)

  const result = await query
    .leftJoin('users as adders', 'adders.id', 'labelled_people.added_by_id')
    .orderBy('labelled_people.id', 'desc')
    .select(
      'labelled_people.application_id',
      'labelled_people.contact_request_id',
      'labelled_people.created_at',
      'applications.status',
      'applications.candidate_headline',
      'contact_requests.shared_email',
      'jobs.id as job_id',
      'jobs.title as job_title',
      'adders.full_name as added_by',
      db.raw('coalesce(applications.candidate_name, contact_requests.shared_name) as name')
    )
    .paginate(page, perPage)

  const adverts = await labelled()
    .groupBy('jobs.id', 'jobs.title')
    .orderBy('jobs.title')
    .orderBy('jobs.id')
    .select('jobs.id', 'jobs.title')

  return {
    total: result.total,
    currentPage: result.currentPage,
    lastPage: result.lastPage,
    adverts: adverts as Array<{ id: number; title: string }>,
    people: result.all().map((row) => ({
      applicationId: row.application_id as number | null,
      contactId: row.contact_request_id as number | null,
      name: row.name as string,
      headline: row.candidate_headline as string | null,
      email: row.shared_email as string | null,
      stage: row.status as Stage | null,
      job: { id: row.job_id as number, title: row.job_title as string },
      by: row.added_by as string | null,
      at: isoOf(row.created_at),
    })),
  }
}

/* ------------------------------------------------------ putting on and off */

export type People = { applications: number[]; contacts?: number[] }

/**
 * Puts a label on people, and makes it if the company has none with that name.
 * The answer says how many of them it could not be put on: whoever withdrew
 * or was never there, which is the same to somebody who does not reach them.
 *
 * The row of the company is locked first, so there is one label with a name,
 * no more than the limit, and none disappears while it is put on. Then the
 * candidates and the applications, so that nobody gets a label after
 * withdrawing or leaving the pool.
 */
export async function putLabel(team: LabelTeam, actor: User, name: string, people: People) {
  return db.transaction(async (trx) => {
    await lockLabels(team.company.id, trx)
    const contacts = await lockContacts(team, people.contacts ?? [], trx)
    const applications = people.applications.length
      ? await labelledApplicants(team, trx)
          .whereIn('applications.id', people.applications)
          .orderBy('applications.id')
          .forUpdate()
          .select('applications.id')
      : []
    const asked = new Set(people.applications).size + new Set(people.contacts).size
    const found = applications.length + contacts.length
    if (!found) {
      throw new LabelRefused(
        asked === 1
          ? 'This person cannot have a label any more.'
          : 'None of them can have a label any more.'
      )
    }

    const { label, isNew } = await labelNamed(team, name, trx)
    const row = { label_id: label.id, added_by_id: actor.id, created_at: new Date() }
    const added = await trx
      .knexQuery()
      .table('labelled_people')
      .insert([
        ...applications.map(({ id }) => ({ ...row, application_id: id, contact_request_id: null })),
        ...contacts.map((id) => ({ ...row, application_id: null, contact_request_id: id })),
      ])
      .onConflict()
      .ignore()
      .returning('id')
    return { label, isNew, found, added: added.length, leftOut: asked - found }
  })
}

/** Answers how many had it. Of people somebody does not reach nobody had it. */
export async function takeLabelOff(team: LabelTeam, labelId: number, people: People) {
  return db.transaction((trx) =>
    remove(
      reachedBy(team, trx)
        .where('labelled_people.label_id', toId(labelId))
        .where((any) => {
          any
            .whereIn('labelled_people.application_id', people.applications)
            .orWhereIn('labelled_people.contact_request_id', people.contacts ?? [])
        })
        .select('labelled_people.id'),
      trx
    )
  )
}

/** The label with this name that somebody knows of, however it is written. */
export function labelByName(team: LabelTeam, name: string) {
  return labelsOf(team).where('key', labelKey(name)).first()
}

async function labelNamed(team: LabelTeam, name: string, trx: TransactionClientContract) {
  const all = await CompanyLabel.query({ client: trx }).where('company_id', team.company.id)
  const key = labelKey(name)
  const existing = all.find((label) => label.key === key)
  if (existing) return { label: existing, isNew: false }
  if (all.length >= LABEL_LIMITS.perCompany) {
    // How many there are would tell others about labels they do not know of.
    throw new LabelRefused(
      team.membership.reach === 'company'
        ? `Your company has ${LABEL_LIMITS.perCompany} labels, which is the most. Use one of them, or delete or merge some first.`
        : 'No more labels can be made. Use one that is there, or ask a colleague who can delete some.',
      'name'
    )
  }
  const label = await CompanyLabel.create(
    { companyId: team.company.id, name, key },
    { client: trx }
  )
  return { label, isNew: true }
}

/** Contacts whose yes counts now, with their accounts locked. */
async function lockContacts(team: LabelTeam, ids: number[], trx: TransactionClientContract) {
  if (!ids.length) return []
  const find = () =>
    labelledContacts(team, trx)
      .whereIn('contact_requests.id', ids)
      .select('contact_requests.id', 'contact_requests.candidate_id')
  const before = await find()
  await trx
    .from('users')
    .whereIn(
      'id',
      before.map((request) => request.candidateId)
    )
    .orderBy('id')
    .forUpdate()
    .select('id')
  const now = await find()
  return now.map((request) => request.id)
}

/* ------------------------------------------------------------ keeping order */

/** For those who see the whole company: it changes what everybody's applicants have. */
export async function renameLabel(company: Pick<Company, 'id'>, id: number, name: string) {
  return db.transaction(async (trx) => {
    await lockLabels(company.id, trx)
    const label = await ofCompany(company, trx).where('id', id).firstOrFail()
    const key = labelKey(name)
    const other = await ofCompany(company, trx).where('key', key).whereNot('id', id).first()
    if (other) {
      throw new LabelRefused(
        `There is a label "${other.name}" already. Merge the two instead.`,
        'name'
      )
    }
    const before = label.name
    await label.merge({ name, key }).save()
    return { label, before }
  })
}

/** Everybody with the first label has the second one instead. */
export async function mergeLabels(company: Pick<Company, 'id'>, id: number, into: number) {
  if (id === into) throw new LabelRefused('Choose another label to merge this one with.')
  return db.transaction(async (trx) => {
    await lockLabels(company.id, trx)
    const label = await ofCompany(company, trx).where('id', id).firstOrFail()
    const target = await ofCompany(company, trx).where('id', into).first()
    if (!target) throw new LabelRefused('That label is not there any more.')

    const mine = () => trx.from('labelled_people').where('label_id', label.id)
    await mine().orderBy('id').forUpdate().select('id')
    await trx.rawQuery(
      `update labelled_people mine set label_id = ?
       where mine.label_id = ? and not exists (
         select 1 from labelled_people theirs
         where theirs.label_id = ?
           and (theirs.application_id = mine.application_id
             or theirs.contact_request_id = mine.contact_request_id)
       )`,
      [target.id, label.id, target.id]
    )
    // With the rows of those who had both.
    await label.delete()
    return { label, target }
  })
}

export async function deleteLabel(company: Pick<Company, 'id'>, id: number) {
  return db.transaction(async (trx) => {
    await lockLabels(company.id, trx)
    const label = await ofCompany(company, trx).where('id', id).firstOrFail()
    await remove(trx.from('labelled_people').where('label_id', id).select('id'), trx)
    await label.delete()
    return label
  })
}

const ofCompany = (company: Pick<Company, 'id'>, trx: TransactionClientContract) =>
  CompanyLabel.query({ client: trx }).where('company_id', company.id)

/** Not `forUpdate`: what only refers to the company, a new advert say, need not wait. */
async function lockLabels(companyId: number, trx: TransactionClientContract) {
  await trx.rawQuery('select id from companies where id = ? for no key update', [companyId])
}

function toId(value: unknown) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? id : 0
}

const isoOf = (at: Date) => at.toISOString()
