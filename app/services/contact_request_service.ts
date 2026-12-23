import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import logger from '@adonisjs/core/services/logger'
import Application from '#models/application'
import CandidateProfile from '#models/candidate_profile'
import type Company from '#models/company'
import ContactRequest from '#models/contact_request'
import type Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import Job from '#models/job'
import User from '#models/user'
import ContactAcceptedNotification from '#mails/contact_accepted_notification'
import ContactRequestNotification from '#mails/contact_request_notification'
import type { SharedPreferences } from '#domain/availability'
import {
  CONTACT_LIMITS,
  askProblem,
  contactStatus,
  isInvitation,
  type RequestKind,
} from '#domain/contact_requests'
import { checkAnswers } from '#domain/screening'
import { announceApplication, insertApplication } from '#services/application_service'
import { mailAddressesOf, type Seat } from '#services/company_people'
import { copyCv, deleteCv } from '#services/cv_storage'
import { allowance } from '#services/billing/allowance'
import { InterviewRefused, invite, inviteOnApplying } from '#services/interview_service'
import { llmAvailable } from '#services/llm/index'
import { visibleTo } from '#services/talent_service'
import { onlyAdverts, type Team } from '#services/team_scope'

/** The field is the one of the form the message belongs to, if any. */
export class ContactRefused extends Error {
  constructor(
    message: string,
    readonly field: 'jobId' | 'kind' | null = null
  ) {
    super(message)
  }
}

/** Required questions of the advert are open; keyed like the form's fields. */
export class AnswersRefused extends Error {
  constructor(readonly errors: Record<string, string>) {
    super('Please answer the questions first.')
  }
}

/**
 * Adverts anyone can see. A company needs one to look at the talent pool,
 * and a request is always about one. None while the company is suspended.
 */
export function openAdverts(companyId: number, trx?: TransactionClientContract) {
  return Job.query({ client: trx })
    .withScopes((scopes) => scopes.listed())
    .where('jobs.company_id', companyId)
    .orderBy('jobs.published_at', 'desc')
}

/** The open adverts that somebody may ask people about. */
export function openAdvertsFor(team: Team, trx?: TransactionClientContract) {
  return onlyAdverts(openAdverts(team.company.id, trx), team)
}

/** What was asked about the adverts that somebody reaches. */
export function requestsOf(team: Team, trx?: TransactionClientContract) {
  return onlyAdverts(
    ContactRequest.query({ client: trx }).where('contact_requests.company_id', team.company.id),
    team,
    'contact_requests.job_id'
  )
}

/**
 * Why somebody cannot be asked about an advert, or null. What stands in the way
 * may be a request of a colleague about an advert that is not given to this
 * person; then they only hear that it is not possible.
 */
export async function problemsWith(
  team: Team,
  candidateId: number,
  trx?: TransactionClientContract
) {
  const all = await ContactRequest.query({ client: trx })
    .where('candidate_id', candidateId)
    .where('company_id', team.company.id)
  const mine = await requestsOf(team, trx).where('candidate_id', candidateId)
  const facts = (requests: ContactRequest[]) =>
    requests.map((other) => ({
      jobId: other.jobId,
      status: other.status,
      expiresAt: other.expiresAt.toJSDate(),
      answeredAt: other.answeredAt?.toJSDate() ?? null,
    }))
  return (jobId: number | null, now: Date) => {
    const problem = askProblem(facts(all), jobId, now)
    if (!problem) return null
    return mine.length === all.length || askProblem(facts(mine), jobId, now) === problem
      ? problem
      : 'Your company cannot ask this person at the moment.'
  }
}

/**
 * Asks somebody to talk about an advert, or invites them to apply for it.
 * Answers null when there is nobody with this id that the company may see.
 *
 * An invitation to somebody who applied already is sent like any other. To
 * refuse it would tell the company that this nameless profile is one of its
 * applicants; the candidate decides about that with the answer.
 */
export async function askToTalk(
  { company, membership }: { company: Company; membership: Seat },
  actor: User,
  publicId: string,
  data: { jobId: number; message: string; kind?: RequestKind }
) {
  const team = { company, membership }
  const kind = data.kind ?? 'talk'
  const canInterview =
    kind === 'interview' && (await llmAvailable('interview', { companyId: company.id }))
  const request = await db.transaction(async (trx) => {
    // The company's row first, so colleagues asking at the same moment
    // cannot get past the daily limit together. Then the candidate's, so
    // that switching off comes either before or after this.
    await trx.from('companies').where('id', company.id).forUpdate().select('id')
    const find = () => visibleTo(company, trx).where('public_id', publicId).first()
    const seen = await find()
    if (!seen) return null
    await trx.from('users').where('id', seen.userId).forUpdate().select('id')
    if (!(await find())) return null

    const now = DateTime.now()
    const job = await openAdvertsFor(team, trx).where('jobs.id', data.jobId).first()
    if (!job) throw new ContactRefused('Choose one of your open adverts.', 'jobId')

    if (kind === 'interview') {
      const guide = await InterviewGuide.query({ client: trx }).where('job_id', job.id).first()
      if (!canInterview || !guide?.enabled) {
        throw new ContactRefused('This advert has no interview at the moment.', 'kind')
      }
      const { why } = await allowance(company.id, 'interviews', { trx })
      if (why) throw new ContactRefused(why, 'kind')
    }

    const problem = (await problemsWith(team, seen.userId, trx))(job.id, now.toJSDate())
    if (problem) throw new ContactRefused(problem)

    const today = await trx
      .from('contact_requests')
      .where('company_id', company.id)
      .where('created_at', '>', now.minus({ days: 1 }).toJSDate())
      .count('* as total')
      .first()
    if (Number(today.total) >= CONTACT_LIMITS.perDay) {
      throw new ContactRefused(
        membership.reach === 'company'
          ? `Your company has sent ${CONTACT_LIMITS.perDay} requests in the last 24 hours. Try again tomorrow.`
          : 'No more requests can be sent today. Try again tomorrow.'
      )
    }

    const created = await ContactRequest.create(
      {
        candidateId: seen.userId,
        companyId: company.id,
        jobId: job.id,
        kind,
        requestedById: actor.id,
        message: data.message,
        status: 'pending',
        expiresAt: now.plus({ days: CONTACT_LIMITS.answerDays }),
      },
      { client: trx }
    )
    created.$setRelated('job', job)
    return created
  })
  if (!request) return null

  const candidate = await User.find(request.candidateId)
  if (candidate) {
    await mail.sendLater(
      new ContactRequestNotification(candidate.email, {
        name: candidate.fullName,
        company: company.name,
        job: request.job.title,
        kind,
        days: CONTACT_LIMITS.answerDays,
        requestId: request.id,
      })
    )
  }
  return request
}

export type Yes = {
  phone: boolean
  cv: boolean
  // For an invitation, as in the form on the advert.
  coverLetter?: string | null
  preferences?: SharedPreferences | null
  answers?: unknown
}

/**
 * The candidate says yes: name and email go to the company, the phone number
 * and a copy of the CV if they chose so. After an invitation that is an
 * application like one from the advert's form, or the one they had sent
 * before; after a request to talk no application is made.
 */
export async function acceptRequest(user: User, id: number, yes: Yes) {
  let accepted
  try {
    accepted = await storeYes(user, id, yes)
  } catch (error) {
    // They applied with the form at the same moment. Now it is there.
    if ((error as { code?: string }).code !== '23505') throw error
    accepted = await storeYes(user, id, yes)
  }
  const { request, isNew } = accepted

  if (isNew) {
    await announceApplication(request.applicationId!, request.job, user)
  } else {
    const team = await mailAddressesOf(request.companyId, 'contacts', { jobId: request.jobId })
    if (team.length) {
      await mail.sendLater(
        new ContactAcceptedNotification(team, request.job.title, request.id, request.kind)
      )
    }
  }
  return { request, isNew, interview: await startInterview(request, isNew) }
}

async function storeYes(user: User, id: number, yes: Yes) {
  let cvCopy: string | null = null
  return db
    .transaction(async (trx) => {
      const request = await openRequest(user, id, trx)
      const job = await openAdverts(request.companyId, trx)
        .where('jobs.id', request.jobId)
        .preload('company')
        .preload('questions')
        .first()
      if (!job) {
        throw new ContactRefused('The advert is not open any more, so nothing was shared.')
      }
      const invitation = isInvitation(request.kind)
      const earlier = invitation
        ? await Application.query({ client: trx })
            .where('job_id', job.id)
            .where('candidate_id', user.id)
            .first()
        : null
      const isNew = invitation && !earlier

      const { answers, errors } = checkAnswers(isNew ? job.questions : [], yes.answers)
      if (Object.keys(errors).length) throw new AnswersRefused(errors)

      const profile = await CandidateProfile.query({ client: trx })
        .where('user_id', user.id)
        .first()
      // An application sent before stays as it was sent.
      const phone = yes.phone && !earlier ? (profile?.phone ?? null) : null
      if (yes.cv && !earlier && profile?.cvPath) cvCopy = await copyCv(profile.cvPath)
      const cv = cvCopy ? { key: cvCopy, name: profile?.cvName ?? 'cv.pdf' } : null

      const application = isNew
        ? await insertApplication(
            user,
            {
              jobId: job.id,
              profile,
              phone,
              cv,
              coverLetter: yes.coverLetter ?? null,
              preferences: yes.preferences ?? null,
              answers,
            },
            trx
          )
        : earlier
      await request
        .merge({
          status: 'accepted',
          answeredAt: DateTime.now(),
          applicationId: application?.id ?? null,
          sharedName: user.fullName,
          sharedEmail: user.email,
          sharedPhone: phone,
          // The application has its own copy, and one is enough.
          sharedCvPath: isNew ? null : (cv?.key ?? null),
          sharedCvName: isNew ? null : (cv?.name ?? null),
        })
        .save()
      request.$setRelated('job', job)
      return { request, isNew }
    })
    .catch(async (error) => {
      await deleteCv(cvCopy)
      throw error
    })
}

/**
 * The advert's written interview, if the invitation was for it or the advert
 * invites everyone. The application stands already, so a problem here is no
 * reason to fail; the team can invite again from the application.
 */
async function startInterview(request: ContactRequest, isNew: boolean): Promise<Interview | null> {
  if (!request.applicationId) return null
  const application = await Application.find(request.applicationId)
  if (!application) return null
  if (request.kind !== 'interview') {
    if (isNew) await inviteOnApplying(application)
    return null
  }
  try {
    const sender = request.requestedById ? await User.find(request.requestedById) : null
    const { interview } = await invite(application, sender, { promised: true })
    return interview
  } catch (error) {
    if (!(error instanceof InterviewRefused)) {
      logger.error({ err: error, application: application.id }, 'could not start an interview')
    }
    return null
  }
}

export async function declineRequest(user: User, id: number) {
  return db.transaction(async (trx) => {
    const request = await openRequest(user, id, trx)
    return request.merge({ status: 'declined', answeredAt: DateTime.now() }).save()
  })
}

/** Closes the requests nobody answered in time; the scheduler calls it. */
export async function endOldRequests(now = DateTime.now()) {
  const rows = await db
    .from('contact_requests')
    .where('status', 'pending')
    .where('expires_at', '<=', now.toJSDate())
    .update({ status: 'ended', updated_at: now.toJSDate() }, ['id'])
  return rows.length
}

/** A request of this candidate that still waits for an answer. */
async function openRequest(user: User, id: number, trx: TransactionClientContract) {
  await trx.from('users').where('id', user.id).forUpdate().select('id')
  const request = await ContactRequest.query({ client: trx })
    .where('candidate_id', user.id)
    .where('id', id)
    .firstOrFail()
  const status = contactStatus(
    { status: request.status, expiresAt: request.expiresAt.toJSDate() },
    new Date()
  )
  if (status === 'ended') throw new ContactRefused('This request has ended. Nothing was shared.')
  if (status !== 'pending') throw new ContactRefused('You answered this request already.')
  return request
}
