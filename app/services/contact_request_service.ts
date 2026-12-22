import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CandidateProfile from '#models/candidate_profile'
import type Company from '#models/company'
import ContactRequest from '#models/contact_request'
import Job from '#models/job'
import User from '#models/user'
import ContactAcceptedNotification from '#mails/contact_accepted_notification'
import ContactRequestNotification from '#mails/contact_request_notification'
import { CONTACT_LIMITS, askProblem, contactStatus } from '#domain/contact_requests'
import { copyCv, deleteCv } from '#services/cv_storage'
import { visibleTo } from '#services/talent_service'

/** The field is the one of the form the message belongs to, if any. */
export class ContactRefused extends Error {
  constructor(
    message: string,
    readonly field: 'jobId' | null = null
  ) {
    super(message)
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

/**
 * Asks somebody to talk about an advert. Answers null when there is nobody
 * with this id that the company may see.
 */
export async function askToTalk(
  company: Company,
  actor: User,
  publicId: string,
  data: { jobId: number; message: string }
) {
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
    const job = await openAdverts(company.id, trx).where('jobs.id', data.jobId).first()
    if (!job) throw new ContactRefused('Choose one of your open adverts.', 'jobId')

    const earlier = await ContactRequest.query({ client: trx })
      .where('candidate_id', seen.userId)
      .where('company_id', company.id)
    const problem = askProblem(
      earlier.map((other) => ({
        jobId: other.jobId,
        status: other.status,
        expiresAt: other.expiresAt.toJSDate(),
        answeredAt: other.answeredAt?.toJSDate() ?? null,
      })),
      job.id,
      now.toJSDate()
    )
    if (problem) throw new ContactRefused(problem)

    const today = await trx
      .from('contact_requests')
      .where('company_id', company.id)
      .where('created_at', '>', now.minus({ days: 1 }).toJSDate())
      .count('* as total')
      .first()
    if (Number(today.total) >= CONTACT_LIMITS.perDay) {
      throw new ContactRefused(
        `Your company has sent ${CONTACT_LIMITS.perDay} requests in the last 24 hours. Try again tomorrow.`
      )
    }

    const created = await ContactRequest.create(
      {
        candidateId: seen.userId,
        companyId: company.id,
        jobId: job.id,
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
        days: CONTACT_LIMITS.answerDays,
        requestId: request.id,
      })
    )
  }
  return request
}

/**
 * The candidate says yes: name and email go to the company, the phone
 * number and a copy of the CV if they chose so. No application is made.
 */
export async function acceptRequest(
  user: User,
  id: number,
  share: { phone: boolean; cv: boolean }
) {
  let cvCopy: string | null = null
  const request = await db
    .transaction(async (trx) => {
      const open = await openRequest(user, id, trx)
      const job = await openAdverts(open.companyId, trx).where('jobs.id', open.jobId).first()
      if (!job) {
        throw new ContactRefused('The advert is not open any more, so nothing was shared.')
      }
      const profile = await CandidateProfile.query({ client: trx })
        .where('user_id', user.id)
        .first()
      if (share.cv && profile?.cvPath) cvCopy = await copyCv(profile.cvPath)
      await open
        .merge({
          status: 'accepted',
          answeredAt: DateTime.now(),
          sharedName: user.fullName,
          sharedEmail: user.email,
          sharedPhone: share.phone ? (profile?.phone ?? null) : null,
          sharedCvPath: cvCopy,
          sharedCvName: cvCopy ? (profile?.cvName ?? 'cv.pdf') : null,
        })
        .save()
      open.$setRelated('job', job)
      return open
    })
    .catch(async (error) => {
      await deleteCv(cvCopy)
      throw error
    })

  const team = await User.query()
    .whereIn('id', (q) =>
      q.from('company_members').where('company_id', request.companyId).select('user_id')
    )
    .select('email')
  if (team.length) {
    await mail.sendLater(
      new ContactAcceptedNotification(
        team.map((member) => member.email),
        request.job.title,
        request.id
      )
    )
  }
  return request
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
