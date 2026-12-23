import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import env from '#start/env'
import type Application from '#models/application'
import Talk from '#models/talk'
import type TalkSlot from '#models/talk_slot'
import { calendarFile } from '#domain/calendar_file'
import { companyWithClient } from '#domain/house'
import { isActive } from '#domain/pipeline'
import { describePlace, isAhead, listNames, talkState } from '#domain/talk'
import { absoluteUrl } from '#services/links'

/**
 * Reading talks: what the service, the pages and the emails all need. The
 * changes are in talk_service.ts.
 */

export function talkQuery(trx?: TransactionClientContract) {
  return Talk.query(trx ? { client: trx } : undefined)
    .preload('slots')
    .preload('people')
    .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
}

/** The talks of an application, the latest first. */
export async function talksOf(applicationId: number): Promise<Talk[]> {
  return talkQuery().where('application_id', applicationId).orderBy('id', 'desc')
}

export function isOnHold({ job }: Application) {
  return job.hiddenAt !== null || job.company.suspendedAt !== null
}

export function stateOf(talk: Talk, now = new Date()) {
  return talkState(
    {
      status: talk.status,
      endsAt: talk.booked?.endsAt.toJSDate() ?? null,
      applicationActive: isActive(talk.application.status) && talk.application.candidateId !== null,
    },
    now
  )
}

/**
 * The times of a talk at which a colleague is booked for another one, with
 * who that is. This is the only thing that decides whether a time is free
 * before it is picked, so a calendar of Google or Microsoft would be asked
 * here as well. When it is picked, the constraint on talk_people decides.
 */
export async function takenTimes(
  talk: Talk,
  trx?: TransactionClientContract
): Promise<Map<number, string[]>> {
  const rows = await (trx ?? db)
    .from('talk_slots as s')
    .join('talk_people as p', 'p.talk_id', 's.talk_id')
    .join('talk_people as other', (join) =>
      join.on('other.user_id', 'p.user_id').andOn('other.talk_id', '<>', 's.talk_id')
    )
    .join('users as u', 'u.id', 'p.user_id')
    .where('s.talk_id', talk.id)
    .whereRaw(`other.busy && tstzrange(s.starts_at, s.ends_at, '[)')`)
    .orderBy('u.id')
    .select('s.id', 'u.full_name')
  const taken = new Map<number, string[]>()
  for (const row of rows) {
    taken.set(row.id, [...new Set([...(taken.get(row.id) ?? []), row.full_name as string])])
  }
  return taken
}

/** The times the applicant can pick now. */
export async function freeTimes(talk: Talk, trx?: TransactionClientContract): Promise<TalkSlot[]> {
  if (!talk.people.length) return []
  const taken = await takenTimes(talk, trx)
  const now = new Date()
  return talk.slots.filter(
    (slot) =>
      slot.id !== talk.slotId && !taken.has(slot.id) && isAhead(slot.startsAt.toJSDate(), now)
  )
}

/** The candidate, or a colleague by their user id. */
export type TalkParty = 'candidate' | number

/** A talk as one of those who take part gets it by email. */
export type TalkView = {
  party: TalkParty
  userId: number | null
  to: string
  name: string
  /** With whom: the company, or the applicant. */
  other: string
  job: string
  zone: string
  people: string
  url: string
}

/** Null when there is nobody (any more) to write to. */
export function viewOf(talk: Talk, party: TalkParty): TalkView | null {
  const { application } = talk
  const { job } = application
  const shared = {
    party,
    job: job.title,
    people: listNames(talk.people.map((person) => person.fullName)),
  }
  if (party === 'candidate') {
    if (!application.candidateEmail) return null
    return {
      ...shared,
      userId: application.candidateId,
      to: application.candidateEmail,
      name: application.candidateName,
      other: companyWithClient(job.company.name, job.client),
      zone: talk.candidateZone ?? talk.teamZone,
      url: absoluteUrl(`/talks/${talk.id}`),
    }
  }
  const person = talk.people.find(({ id }) => id === party)
  if (!person) return null
  return {
    ...shared,
    userId: person.id,
    to: person.email,
    name: person.fullName,
    other: application.candidateName,
    zone: talk.teamZone,
    url: absoluteUrl(`/employer/applications/${application.id}/talk`),
  }
}

/** Everybody who takes part. */
export function partiesOf(talk: Talk): TalkParty[] {
  return ['candidate', ...talk.people.map((person) => person.id)]
}

/** Emails come from this address, and calendars expect the same one here. */
export const organizer = () => ({
  name: 'job-portal',
  email: env.get('MAIL_FROM', 'jobs@example.com'),
})

/** The calendar file of a booked talk, for one of those who take part. */
export function requestFile(talk: Talk, view: TalkView): string {
  const booked = talk.booked!
  return calendarFile({
    method: 'REQUEST',
    uid: talk.uid,
    sequence: talk.revision - 1,
    stamp: talk.revisedAt!.toJSDate(),
    from: booked.startsAt.toJSDate(),
    to: booked.endsAt.toJSDate(),
    summary: `Talk with ${view.other}: ${view.job}`,
    location: describePlace(talk.placeKind, talk.place),
    description: [
      `Takes part for the company: ${view.people}`,
      describePlace(talk.placeKind, talk.place),
      `Another time, or cancel: ${view.url}`,
    ].join('\n'),
    url: view.url,
    organizer: organizer(),
    attendee: { name: view.name, email: view.to },
  })
}
