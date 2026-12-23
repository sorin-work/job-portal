import type Application from '#models/application'
import CandidatePreference from '#models/candidate_preference'
import Talk from '#models/talk'
import type TalkSlot from '#models/talk_slot'
import type User from '#models/user'
import { companyWithClient } from '#domain/house'
import { isActive } from '#domain/pipeline'
import { isAhead, placeBefore } from '#domain/talk'
import { freeTimes, isOnHold, stateOf, takenTimes, talksOf } from '#services/talk_facts'
import { whoMayTakePart } from '#services/team_service'

const span = (slot: TalkSlot) => ({
  id: slot.id,
  from: slot.startsAt.toUTC().toISO()!,
  to: slot.endsAt.toUTC().toISO()!,
})

/** Whether the booked time is still ahead, so that it can be moved or cancelled. */
const canChange = (talk: Talk) => !talk.booked || talk.booked.startsAt.toMillis() > Date.now()

/**
 * The candidate's page. A time that is taken is left out without a word: it
 * would say that there are others. While the advert is hidden or the company
 * suspended nothing leads to the meeting.
 */
export async function talkForCandidate(talk: Talk) {
  const { application } = talk
  const state = stateOf(talk)
  const onHold = isOnHold(application)
  const changeable = canChange(talk)
  const canPick =
    (state === 'open' || state === 'booked') &&
    !onHold &&
    changeable &&
    isActive(application.status)
  const times = canPick ? await freeTimes(talk) : []
  const preference = await CandidatePreference.find(application.candidateId!)
  return {
    id: talk.id,
    applicationId: application.id,
    state,
    onHold,
    canPick,
    canCancel: (state === 'open' || state === 'booked') && changeable,
    cancelledBy: state === 'cancelled' ? (talk.cancelledBy ?? 'closed') : null,
    job: {
      title: application.job.title,
      company: companyWithClient(application.job.company.name, application.job.client),
    },
    minutes: talk.minutes,
    message: talk.message,
    people: talk.people.map((person) => person.fullName),
    place:
      state === 'booked' && !onHold
        ? { kind: talk.placeKind, text: talk.place }
        : { kind: talk.placeKind, text: null },
    placeBefore: placeBefore(talk.placeKind, talk.place),
    booked: talk.booked && span(talk.booked),
    times: times.map(span),
    asked: talk.askedAt !== null,
    note: talk.candidateNote,
    // The one chosen for this talk is also the one in the emails.
    timeZone: talk.candidateZone ?? preference?.timeZone ?? null,
  }
}

/** Which of these applications have times to pick from, or a talk ahead. */
export async function talksAhead(applicationIds: number[]) {
  if (!applicationIds.length) return new Map<number, { id: number; booked: boolean }>()
  const talks = await Talk.query()
    .whereIn('application_id', applicationIds)
    .whereIn('status', ['open', 'booked'])
    .preload('slots')
  return new Map(
    talks
      .filter((talk) => talk.status === 'open' || talk.booked!.endsAt.toMillis() > Date.now())
      .map((talk) => [talk.applicationId, { id: talk.id, booked: talk.status === 'booked' }])
  )
}

/** A line about the latest talk for the candidate's page of the application. */
export async function talkLinkForCandidate(application: Application) {
  const [talk] = await talksOf(application.id)
  if (!talk) return null
  return { id: talk.id, state: stateOf(talk), booked: talk.booked && span(talk.booked) }
}

/** The card on the page of an applicant. */
export async function talkForApplicant(application: Application) {
  const [talk] = await talksOf(application.id)
  const active = isActive(application.status) && application.candidateId !== null
  const free = talk && stateOf(talk) === 'open' ? await freeTimes(talk) : []
  return {
    active,
    talk: talk
      ? {
          state: stateOf(talk),
          booked: talk.booked && span(talk.booked),
          people: talk.people.map((person) => person.fullName),
          free: free.length,
          asked: talk.askedAt !== null,
        }
      : null,
  }
}

export type SlotState = 'free' | 'taken' | 'late' | 'booked'

/** The team's page: the latest talk with all its times, and the ones before. */
export async function talkForTeam(application: Application, viewer: User) {
  const [talk, ...earlier] = await talksOf(application.id)
  const people = await whoMayTakePart(application)
  const current = talk && (await teamTalk(talk))
  return {
    active: isActive(application.status) && application.candidateId !== null,
    // Only what the applicant shares with this application.
    applicantZone: application.preferences?.timeZone ?? null,
    people: people.map(({ id, fullName, seat }) => ({
      id,
      name: fullName,
      me: id === viewer.id,
      /** Being chosen gives them the applicant. */
      isGiven: seat.reach === 'applicants',
    })),
    talk: current ?? null,
    earlier: earlier.map((old) => ({
      id: old.id,
      state: stateOf(old),
      booked: old.booked && span(old.booked),
    })),
  }
}

async function teamTalk(talk: Talk) {
  const taken = await takenTimes(talk)
  const now = new Date()
  const stateOfSlot = (slot: TalkSlot): SlotState => {
    if (slot.id === talk.slotId) return 'booked'
    if (!isAhead(slot.startsAt.toJSDate(), now)) return 'late'
    return taken.has(slot.id) ? 'taken' : 'free'
  }
  return {
    id: talk.id,
    state: stateOf(talk),
    onHold: isOnHold(talk.application),
    canChange: canChange(talk),
    cancelledBy: talk.cancelledBy,
    minutes: talk.minutes,
    placeKind: talk.placeKind,
    place: talk.place,
    message: talk.message,
    people: talk.people.map(({ id, fullName }) => ({ id, name: fullName })),
    booked: talk.booked && span(talk.booked),
    asked: talk.status === 'open' && talk.askedAt !== null,
    note: talk.candidateNote,
    times: talk.slots.map((slot) => ({
      ...span(slot),
      state: stateOfSlot(slot),
      takenBy: taken.get(slot.id) ?? [],
    })),
  }
}
