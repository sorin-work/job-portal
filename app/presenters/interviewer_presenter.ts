import type Application from '#models/application'
import ApplicationNote from '#models/application_note'
import ApplicationRating from '#models/application_rating'
import type User from '#models/user'
import { STAGE_LABELS } from '#domain/pipeline'
import { formsForApplicant } from '#presenters/interview_form_presenter'
import { serializeProfileCopy } from '#presenters/profile_presenter'
import { cvUrl } from '#services/cv_links'
import { stateOf, talksOf } from '#services/talk_facts'
import { applicantsOf, type Team } from '#services/team_scope'

/**
 * An applicant for somebody who only holds the conversation. What is here was
 * put in on purpose; it is not the big page with parts left out, so what is
 * added there later does not appear here by itself.
 *
 * The CV is in it: without it there is little to talk about. The email address
 * and the phone number are not: the talk is arranged on the site and everybody
 * gets the place from there. A CV mostly has them as well, which is why the
 * docs do not promise that they are hidden. The answers to the questions of the
 * advert are left out, since companies ask about pay in them, and so is what
 * others think, so that everybody makes up their own mind.
 */
export async function applicantForInterviewer(application: Application, viewer: User) {
  const notes = await ApplicationNote.query()
    .where('application_id', application.id)
    .where('author_id', viewer.id)
    .orderBy('id', 'desc')
  const rating = await ApplicationRating.query()
    .where('application_id', application.id)
    .where('user_id', viewer.id)
    .first()
  return {
    application: {
      id: application.id,
      name: application.candidateName,
      headline: application.candidateHeadline,
      stage: STAGE_LABELS[application.status],
      status: application.status,
      createdAt: application.createdAt.toISO()!,
      anonymised: application.anonymisedAt !== null,
      coverLetter: application.coverLetter,
      profile: serializeProfileCopy(application),
      availableFrom: application.preferences?.availableFrom ?? null,
      hoursPerWeek: application.preferences?.hoursPerWeek ?? null,
      timeZone: application.preferences?.timeZone ?? null,
      cv: application.cvPath
        ? { name: application.cvName ?? 'cv.pdf', url: cvUrl('application', application.id) }
        : null,
      notes: notes.map((note) => ({
        id: note.id,
        body: note.body,
        at: note.createdAt.toISO()!,
        mine: true,
      })),
      rating: rating?.score ?? null,
    },
    job: application.job.title,
    jobId: application.jobId,
    talk: await talkOf(application.id, viewer),
    // Their own form about the talk. Of those of others only how many there are.
    interviewForms: await formsForApplicant(application, viewer),
  }
}

/** The latest talk they take part in. */
async function talkOf(applicationId: number, viewer: User) {
  const talks = await talksOf(applicationId)
  const talk = talks.find(({ people }) => people.some(({ id }) => id === viewer.id))
  if (!talk) return null
  return {
    state: stateOf(talk),
    booked: talk.booked && {
      id: talk.booked.id,
      from: talk.booked.startsAt.toUTC().toISO()!,
      to: talk.booked.endsAt.toUTC().toISO()!,
    },
    minutes: talk.minutes,
    placeKind: talk.placeKind,
    place: talk.place,
    message: talk.message,
    people: talk.people.map((person) => person.fullName),
  }
}

/** Everybody given to them, the latest application first. */
export async function applicantsGiven(team: Team, viewer: User, page: number) {
  const result = await applicantsOf(team)
    .preload('job')
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .paginate(page, 30)
  const applicants = await Promise.all(
    result.all().map(async (application) => ({
      id: application.id,
      name: application.candidateName,
      job: application.job.title,
      status: application.status,
      stage: STAGE_LABELS[application.status],
      talk: await talkOf(application.id, viewer),
    }))
  )
  return { applicants, meta: { currentPage: result.currentPage, lastPage: result.lastPage } }
}
