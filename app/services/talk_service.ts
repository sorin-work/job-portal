import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application, { type ApplicationStatus } from '#models/application'
import Talk from '#models/talk'
import TalkSlot from '#models/talk_slot'
import TalkBookedNotification, { type TalkChange } from '#mails/talk_booked_notification'
import TalkCancelledNotification, { type CancelReason } from '#mails/talk_cancelled_notification'
import TalkInvitationNotification from '#mails/talk_invitation_notification'
import TalkReminderNotification from '#mails/talk_reminder_notification'
import TalkTimesWantedNotification from '#mails/talk_times_wanted_notification'
import { isActive } from '#domain/pipeline'
import { TALK_LIMITS, TALK_REMINDER_HOURS, isAhead, type TalkPlace } from '#domain/talk'
import { peopleOf, reaching, type CompanyPerson } from '#services/company_people'
import {
  freeTimes,
  isOnHold,
  partiesOf,
  stateOf,
  talkQuery,
  viewOf,
  type TalkParty,
} from '#services/talk_facts'
import { giveApplicant, whoMayTakePart } from '#services/team_service'
import { onlyApplicants, type Team } from '#services/team_scope'

/**
 * Talks with a person: the team offers times, the applicant picks one, and
 * either side can move or cancel it. None of this moves the application.
 *
 * Every change happens under the lock of the application and then of the
 * talk, and queues its emails in the same transaction. Whether a colleague
 * is free is decided by the constraint on talk_people when the time is
 * booked; what is read before that only decides what is shown.
 *
 * To connect a calendar of Google or Microsoft: `announce` and `cancelTime`
 * are the two places every change of a booked time goes through, and
 * `takenTimes` in talk_facts.ts is where a time turns out not to be free.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class TalkRefused extends Error {}

const GONE = 'This time is not available any more. Please pick another one.'
const HOLD =
  'Nothing can be booked while the advert is hidden or the company is suspended. Cancelling is still possible.'

/* ---------------------------------------------------------------- loading */

/** A talk of this candidate. 404 for everyone else's. */
export async function findTalkForCandidate(userId: number, id: unknown): Promise<Talk> {
  return talkQuery()
    .where('id', Number(id) || 0)
    .whereHas('application', (q) => q.where('candidate_id', userId))
    .firstOrFail()
}

export async function findTalkForCompany(team: Team, id: unknown): Promise<Talk> {
  return talkQuery()
    .where('id', Number(id) || 0)
    .whereHas('application', (q) =>
      onlyApplicants(
        q.whereHas('job', (job) => job.where('company_id', team.company.id)),
        team
      )
    )
    .firstOrFail()
}

/* --------------------------------------------------------------- changing */

/** Two bookings met: the constraint refused one, or both waited for each other. */
function isLostRace(error: unknown) {
  return ['23P01', '40P01'].includes((error as { code?: string }).code ?? '')
}

async function lockTalk(id: number, trx: TransactionClientContract): Promise<Talk | null> {
  const row = await trx.from('talks').where('id', id).select('application_id').first()
  if (!row) return null
  await trx.from('applications').where('id', row.application_id).forUpdate().select('id')
  return talkQuery(trx).where('id', id).forUpdate().first()
}

/** Every change of a talk goes through here. `lost` is what to say when a colleague is taken. */
async function change<Result>(
  id: number,
  work: (talk: Talk, trx: TransactionClientContract) => Promise<Result>,
  lost = GONE
): Promise<Result> {
  try {
    return await db.transaction(async (trx) => {
      const talk = await lockTalk(id, trx)
      if (!talk) throw new TalkRefused('This talk is not here any more.')
      const result = await work(talk, trx)
      await talk.save()
      return result
    })
  } catch (error) {
    if (isLostRace(error)) throw new TalkRefused(lost)
    throw error
  }
}

function refuseUnlessCurrent(talk: Talk) {
  const state = stateOf(talk)
  if (state === 'cancelled') throw new TalkRefused('This talk is cancelled.')
  if (state === 'over') throw new TalkRefused('This talk is over.')
}

function refuseUnlessBookable(talk: Talk) {
  refuseUnlessCurrent(talk)
  if (!isActive(talk.application.status)) {
    throw new TalkRefused('This application is closed, so the time stays as it is.')
  }
  if (isOnHold(talk.application)) throw new TalkRefused(HOLD)
}

function refuseOnceStarted(talk: Talk) {
  if (talk.status === 'booked' && talk.booked!.startsAt <= DateTime.now()) {
    throw new TalkRefused('This talk has started already.')
  }
}

/** Any number that is ours; the other half of the key is the colleague. */
const LOCKS = 41

/**
 * Books the colleagues of a talk for a time, or fails with an error of the
 * constraint. The locks only keep two bookings of the same people from
 * waiting for each other until the database gives up on one.
 */
async function takePeople(talk: Talk, slot: TalkSlot, trx: TransactionClientContract) {
  const ids = talk.people.map((person) => person.id).sort((a, b) => a - b)
  for (const id of ids) await trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [LOCKS, id])
  for (const id of ids) {
    await trx.rawQuery(
      `UPDATE talk_people SET busy = tstzrange(?::timestamptz, ?::timestamptz, '[)')
        WHERE talk_id = ? AND user_id = ?`,
      [slot.startsAt.toJSDate(), slot.endsAt.toJSDate(), talk.id, id]
    )
  }
}

async function freePeople(talk: Talk, trx: TransactionClientContract) {
  await trx.from('talk_people').where('talk_id', talk.id).update({ busy: null })
}

/** The entry in the calendars changes. */
function revise(talk: Talk) {
  talk.revision += 1
  // Whole seconds, as the file has them.
  talk.revisedAt = DateTime.now().startOf('second')
}

/** Tells these about the booked time, with the file for their calendar. */
async function announce(
  talk: Talk,
  parties: TalkParty[],
  kind: TalkChange,
  trx: TransactionClientContract
) {
  await talk.save()
  for (const party of parties) {
    const view = viewOf(talk, party)
    if (view) await mail.sendLater(new TalkBookedNotification(talk, view, kind), { client: trx })
  }
}

/** Tells these that the time is off. Without a booked time there is nothing in a calendar. */
async function cancelTime(
  talk: Talk,
  parties: Array<TalkParty | 'company'>,
  why: CancelReason,
  trx: TransactionClientContract
) {
  const { booked } = talk
  for (const party of parties) {
    const message = await TalkCancelledNotification.make(
      {
        talkId: talk.id,
        applicationId: talk.applicationId,
        uid: talk.uid,
        revision: talk.revision,
        time: booked && {
          from: booked.startsAt.toUTC().toISO()!,
          to: booked.endsAt.toUTC().toISO()!,
          stamp: talk.revisedAt!.toUTC().toISO()!,
        },
        zone: party === 'candidate' ? (talk.candidateZone ?? talk.teamZone) : talk.teamZone,
        why,
        party,
      },
      trx
    )
    if (message) await mail.sendLater(message, { client: trx })
  }
}

/** Ends a talk, booked or not. */
async function end(
  talk: Talk,
  why: 'candidate' | 'team' | 'closed' | 'left',
  parties: Array<TalkParty | 'company'>,
  trx: TransactionClientContract
) {
  if (talk.status === 'booked') {
    await freePeople(talk, trx)
    revise(talk)
  }
  talk.merge({ status: 'cancelled', cancelledBy: why })
  await talk.save()
  await cancelTime(talk, parties, why, trx)
}

/* --------------------------------------------------------------- the team */

export type TalkDetails = {
  placeKind: TalkPlace
  place: string
  /** User ids of the colleagues who take part. */
  people: number[]
  message: string | null
}

/** The user ids of everybody who works for the company and can open this application. */
async function reachingIt(
  application: Application,
  people: CompanyPerson[],
  trx?: TransactionClientContract
) {
  const able = await reaching(people, { applicationId: application.id }, trx)
  return new Set(able.map((person) => person.id))
}

/**
 * Whoever takes part gets the name and the time by email, so they have to be
 * able to open the applicant. For an interviewer being chosen is enough: the
 * applicant is given to them with it.
 */
async function letTakePart(
  application: Application,
  ids: number[],
  trx: TransactionClientContract
) {
  const able = await whoMayTakePart(application, trx)
  if (!ids.length || ids.some((id) => !able.some((person) => person.id === id))) {
    throw new TalkRefused('Choose who takes part from the people of your company.')
  }
  await giveApplicant(
    application.id,
    able.filter((person) => ids.includes(person.id)),
    trx
  )
}

async function addTimes(talk: Talk, times: Date[], trx: TransactionClientContract) {
  const known = new Set(talk.slots.map((slot) => slot.startsAt.toMillis()))
  await TalkSlot.createMany(
    times
      .filter((at) => !known.has(at.getTime()))
      .map((at) => ({
        talkId: talk.id,
        startsAt: DateTime.fromJSDate(at),
        endsAt: DateTime.fromJSDate(at).plus({ minutes: talk.minutes }),
      })),
    { client: trx }
  )
  await talk.load('slots')
}

async function invite(talk: Talk, more: boolean, trx: TransactionClientContract) {
  const view = viewOf(talk, 'candidate')
  if (!view) return
  const details = { talkId: talk.id, minutes: talk.minutes, more }
  await mail.sendLater(new TalkInvitationNotification(view, details), { client: trx })
}

async function refuseIfNoneFree(talk: Talk, trx: TransactionClientContract) {
  if (!talk.people.length) {
    throw new TalkRefused(
      'Choose first who takes part. Whoever did does not work for you any more.'
    )
  }
  const free = await freeTimes(talk, trx)
  if (!free.length) {
    throw new TalkRefused('Whoever takes part has another talk at every one of these times.')
  }
}

/** Offers an applicant times for a talk. Always a click by a person. */
export async function offerTalk(
  applicationId: number,
  offer: TalkDetails & { times: Date[]; minutes: number; zone: string }
): Promise<Talk> {
  const { times, zone, people, ...details } = offer
  return db.transaction(async (trx) => {
    // Two people of the team can click at once.
    const application = await Application.query({ client: trx })
      .where('id', applicationId)
      .forUpdate()
      .preload('job', (q) => q.preload('company'))
      .firstOrFail()
    if (!isActive(application.status) || !application.candidateId || !application.candidateEmail) {
      throw new TalkRefused('This application is closed, so there is nobody to talk to.')
    }
    if (isOnHold(application)) throw new TalkRefused(HOLD)
    const before = await talkQuery(trx)
      .where('application_id', applicationId)
      .whereIn('status', ['open', 'booked'])
      .forUpdate()
      .first()
    if (before) {
      if (stateOf(before) !== 'over') {
        throw new TalkRefused('There is a talk already. You can offer other times for that one.')
      }
      before.status = 'done'
      await before.save()
    }
    await letTakePart(application, people, trx)

    const { id } = await Talk.create(
      { applicationId, ...details, uid: randomUUID(), teamZone: zone, status: 'open' },
      { client: trx }
    )
    await trx
      .table('talk_people')
      .multiInsert(people.map((userId) => ({ talk_id: id, user_id: userId })))
    const talk = await talkQuery(trx).where('id', id).firstOrFail()
    await addTimes(talk, times, trx)
    await refuseIfNoneFree(talk, trx)
    await invite(talk, false, trx)
    return talk
  })
}

/**
 * More times. For a booked talk that means: the booked one is given up, and
 * the applicant picks again. `insteadOf` is what the page showed as booked,
 * so that nobody gives up a time they have not seen.
 */
export async function offerTimes(
  talkId: number,
  offer: { times: Date[]; zone: string; insteadOf: number | null }
): Promise<{ moved: boolean }> {
  return change(talkId, async (talk, trx) => {
    refuseUnlessBookable(talk)
    refuseOnceStarted(talk)
    const name = talk.application.candidateName
    if (talk.slotId !== offer.insteadOf) {
      throw new TalkRefused(
        talk.slotId
          ? `${name} has picked a time in the meantime. Please look at it first.`
          : `The booked time was given up already. ${name} can pick another one.`
      )
    }
    const upcoming = talk.slots.filter((slot) => slot.endsAt > DateTime.now()).length
    if (upcoming + offer.times.length > TALK_LIMITS.times) {
      throw new TalkRefused(
        `Offer at most ${TALK_LIMITS.times} times at once. Withdraw some of the others first.`
      )
    }

    const { booked } = talk
    if (booked) {
      revise(talk)
      await cancelTime(talk, partiesOf(talk), 'moved', trx)
      await freePeople(talk, trx)
      talk.merge({ status: 'open', slotId: null, remindedAt: null })
      await talk.save()
      await booked.delete()
      await talk.load('slots')
    }
    talk.merge({ teamZone: offer.zone, candidateNote: null, askedAt: null })
    await addTimes(talk, offer.times, trx)
    await refuseIfNoneFree(talk, trx)
    if (!booked) await invite(talk, true, trx)
    return { moved: booked !== null }
  })
}

/** Takes one time off the list. Nobody is told: it was only an offer. */
export async function withdrawTime(talkId: number, slotId: number) {
  await change(talkId, async (talk) => {
    refuseUnlessCurrent(talk)
    const slot = talk.slots.find((item) => item.id === slotId)
    // The second of two clicks.
    if (!slot) return
    if (slot.id === talk.slotId) {
      throw new TalkRefused(
        `${talk.application.candidateName} has picked this time. Offer others instead, or cancel the talk.`
      )
    }
    await slot.delete()
  })
}

/** Another place, other people or another message. The time stays. */
export async function updateTalk(talkId: number, details: TalkDetails) {
  await change(
    talkId,
    async (talk, trx) => {
      refuseUnlessBookable(talk)
      refuseOnceStarted(talk)
      await letTakePart(talk.application, details.people, trx)
      const { people, ...rest } = details
      const before = talk.people.map((person) => person.id)
      const added = people.filter((id) => !before.includes(id))
      const removed = before.filter((id) => !people.includes(id))
      const newPlace = talk.place !== rest.place || talk.placeKind !== rest.placeKind
      talk.merge(rest)

      if (removed.length) {
        await trx.from('talk_people').where('talk_id', talk.id).whereIn('user_id', removed).delete()
      }
      if (added.length) {
        await trx
          .table('talk_people')
          .multiInsert(added.map((userId) => ({ talk_id: talk.id, user_id: userId })))
      }
      if (added.length || removed.length) await talk.load('people')
      if (!talk.booked || !(newPlace || added.length || removed.length)) return

      await takePeople(talk, talk.booked, trx)
      revise(talk)
      await announce(
        talk,
        partiesOf(talk).filter((party) => !added.includes(party as number)),
        'changed',
        trx
      )
      await announce(talk, added, 'booked', trx)
      await cancelTime(talk, removed, 'removed', trx)
    },
    'Somebody you chose has another talk at this time.'
  )
}

/** Either side does not want the talk, or not any more. */
export async function cancelTalk(talkId: number, by: 'candidate' | 'team', note?: string | null) {
  await change(talkId, async (talk, trx) => {
    // The second of two clicks.
    if (talk.status === 'cancelled') return
    refuseUnlessCurrent(talk)
    refuseOnceStarted(talk)
    if (by === 'candidate') talk.candidateNote = note ?? null
    const everybody = partiesOf(talk)
    // Without a booking only the other side has to hear of it.
    const parties =
      talk.status === 'booked'
        ? everybody
        : everybody.filter((party) => (party === 'candidate') === (by === 'team'))
    await end(talk, by, parties, trx)
  })
}

/* ---------------------------------------------------------- the applicant */

/**
 * Books a time, or moves the talk to it. `insteadOf` is what the page showed
 * as booked: a second tab must not move a talk by accident.
 */
export async function pickTime(
  talkId: number,
  choice: { slotId: number; insteadOf: number | null; zone: string }
): Promise<TalkChange | 'same'> {
  return change(talkId, async (talk, trx) => {
    refuseUnlessCurrent(talk)
    // The second of two clicks.
    if (talk.slotId === choice.slotId) return 'same' as const
    refuseUnlessBookable(talk)
    refuseOnceStarted(talk)
    if (talk.slotId !== choice.insteadOf) {
      throw new TalkRefused(
        talk.slotId
          ? 'You have picked a time already. Have a look at it before you move the talk.'
          : 'The company had to give up the time you had. Please pick another one.'
      )
    }
    await dropAbsent(talk, trx)
    const slot = talk.slots.find((item) => item.id === choice.slotId)
    if (!slot || !talk.people.length || !isAhead(slot.startsAt.toJSDate(), new Date())) {
      throw new TalkRefused(GONE)
    }
    await takePeople(talk, slot, trx)

    const kind = talk.status === 'booked' ? 'moved' : 'booked'
    // Somebody who books for tomorrow has just been told when it is.
    const soon = slot.startsAt.diffNow('hours').hours <= TALK_REMINDER_HOURS
    talk.merge({
      status: 'booked',
      slotId: slot.id,
      candidateZone: choice.zone,
      remindedAt: soon ? DateTime.now() : null,
      candidateNote: null,
      askedAt: null,
    })
    revise(talk)
    await announce(talk, partiesOf(talk), kind, trx)
    return kind
  })
}

/** None of the times suits the applicant. Once for the times on offer. */
export async function askForOtherTimes(talkId: number, note: string | null) {
  await change(talkId, async (talk, trx) => {
    refuseUnlessBookable(talk)
    if (talk.status !== 'open') {
      throw new TalkRefused('You have picked a time already. You can move or cancel the talk.')
    }
    if (talk.askedAt) throw new TalkRefused('The company knows already that no time suits you.')
    talk.merge({ askedAt: DateTime.now(), candidateNote: note })
    await talk.save()
    const to = await TalkTimesWantedNotification.receivers(talk, trx)
    if (to.length) await mail.sendLater(new TalkTimesWantedNotification(to, talk), { client: trx })
  })
}

/* ------------------------------------------------ when other things change */

/**
 * The application was withdrawn, rejected or filled. Called in the
 * transaction that does it. What was on offer ends, also for the case that
 * a rejection is taken back later, and a booked talk is cancelled. Somebody
 * who is hired keeps the talk they have.
 */
export async function closeTalk(
  applicationId: number,
  to: ApplicationStatus,
  trx: TransactionClientContract
) {
  if (isActive(to)) return
  const talk = await talkQuery(trx)
    .where('application_id', applicationId)
    .whereIn('status', ['open', 'booked'])
    .forUpdate()
    .first()
  if (!talk) return
  if (talk.status === 'booked' && (to === 'hired' || talk.booked!.startsAt <= DateTime.now())) {
    return
  }
  // The email about the application says enough about times on offer.
  await end(talk, 'closed', talk.status === 'booked' ? partiesOf(talk) : [], trx)
}

/** Takes out who cannot open the applicant any more. True if somebody was. */
async function dropAbsent(talk: Talk, trx: TransactionClientContract) {
  const people = await peopleOf(talk.application.job.companyId, trx)
  const working = await reachingIt(talk.application, people, trx)
  const absent = talk.people.filter((person) => !working.has(person.id)).map(({ id }) => id)
  if (!absent.length) return false
  await trx.from('talk_people').where('talk_id', talk.id).whereIn('user_id', absent).delete()
  await talk.load('people')
  return true
}

/**
 * Somebody left the company, on whatever way, or cannot open the applicant
 * any more: their role is another one, or the advert or the applicant was taken
 * from them. A talk goes on with the others. Without any, a booked one is
 * cancelled, so that no applicant sits there alone; one with times on offer
 * waits for the team to say who takes part, and shows no times until then. The
 * scheduler calls this for all companies, because being an admin ends without a
 * word to anyone.
 */
export async function releaseAbsentPeople(companyId?: number): Promise<number> {
  // Not the talks of the past: there are more of those every week.
  const query = talkQuery()
    .where((q) =>
      q
        .where('status', 'open')
        .orWhere((booked) =>
          booked
            .where('status', 'booked')
            .whereRaw(
              'EXISTS (SELECT 1 FROM talk_slots s WHERE s.id = talks.slot_id AND s.ends_at > ?)',
              [new Date()]
            )
        )
    )
    .orderBy('id', 'asc')
  if (companyId !== undefined) {
    query.whereHas('application', (q) =>
      q.whereHas('job', (job) => job.where('company_id', companyId))
    )
  }
  const teams = new Map<number, CompanyPerson[]>()
  let changed = 0
  for (const talk of await query) {
    const { companyId: id } = talk.application.job
    if (!teams.has(id)) teams.set(id, await peopleOf(id))
    const working = await reachingIt(talk.application, teams.get(id)!)
    const alone = talk.status === 'booked' && !talk.people.length
    if (!alone && talk.people.every((person) => working.has(person.id))) continue
    try {
      await change(talk.id, async (row, trx) => {
        await dropAbsent(row, trx)
        if (row.status !== 'booked' || row.people.length || stateOf(row) === 'over') return
        await end(row, 'left', ['candidate', 'company'], trx)
      })
      changed += 1
    } catch (error) {
      logger.error({ err: error, talk: talk.id }, 'could not take somebody out of a talk')
    }
  }
  return changed
}

/**
 * For the scheduler: a reminder the day before, once for the time that is
 * booked. A talk that moves gets one for its new time.
 */
export async function remindOfTalks(): Promise<number> {
  const now = DateTime.now()
  const until = now.plus({ hours: TALK_REMINDER_HOURS })
  const due = await db
    .from('talks as t')
    .join('talk_slots as s', 's.id', 't.slot_id')
    .join('applications as a', 'a.id', 't.application_id')
    .join('jobs as j', 'j.id', 'a.job_id')
    .join('companies as c', 'c.id', 'j.company_id')
    .where('t.status', 'booked')
    .whereNull('t.reminded_at')
    .whereNull('j.hidden_at')
    .whereNull('c.suspended_at')
    .where('s.starts_at', '>', now.toJSDate())
    .where('s.starts_at', '<=', until.toJSDate())
    .orderBy('t.id')
    .select('t.id')
  let reminded = 0
  for (const { id } of due) {
    try {
      const done = await change(id, async (talk, trx) => {
        // Another scheduler, or the talk has moved.
        if (talk.status !== 'booked' || talk.remindedAt || isOnHold(talk.application)) return false
        if (talk.booked!.startsAt > until || talk.booked!.startsAt <= now) return false
        talk.remindedAt = DateTime.now()
        for (const party of partiesOf(talk)) {
          const view = viewOf(talk, party)
          if (view) await mail.sendLater(new TalkReminderNotification(talk, view), { client: trx })
        }
        return true
      })
      if (done) reminded += 1
    } catch (error) {
      logger.error({ err: error, talk: id }, 'could not remind of a talk')
    }
  }
  return reminded
}

/**
 * Deletes the talks of these applications, for deleting an account. The
 * colleagues who are booked are told, without a name: they would wait.
 */
export async function removeTalks(applicationIds: number[], trx: TransactionClientContract) {
  await trx
    .from('applications')
    .whereIn('id', applicationIds)
    .orderBy('id')
    .forUpdate()
    .select('id')
  const talks = await talkQuery(trx)
    .whereIn('application_id', applicationIds)
    .orderBy('id', 'asc')
    .forUpdate()
  for (const talk of talks) {
    if (talk.status === 'booked' && talk.booked!.startsAt > DateTime.now()) {
      revise(talk)
      const colleagues = partiesOf(talk).filter((party) => party !== 'candidate')
      await cancelTime(talk, colleagues, 'deleted', trx)
    }
    await trx.from('talks').where('id', talk.id).delete()
  }
}
