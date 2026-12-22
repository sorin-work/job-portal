import Application from '#models/application'
import CandidatePreference from '#models/candidate_preference'
import ContactRequest from '#models/contact_request'
import Interview from '#models/interview'
import type User from '#models/user'
import { contactStatus, isInvitation } from '#domain/contact_requests'
import { STAGE_LABELS } from '#domain/pipeline'
import { serializeOwnPreferences } from '#presenters/availability_presenter'
import { cvUrl } from '#services/cv_links'

const statusOf = (request: ContactRequest) =>
  contactStatus({ status: request.status, expiresAt: request.expiresAt.toJSDate() }, new Date())

/** What was shared with a yes; null for every other request. */
function shared(request: ContactRequest) {
  if (request.status !== 'accepted') return null
  return {
    name: request.sharedName,
    email: request.sharedEmail,
    phone: request.sharedPhone,
    cv: request.sharedCvPath
      ? { name: request.sharedCvName ?? 'cv.pdf', url: cvUrl('contact', request.id) }
      : null,
  }
}

export function serializeForCandidate(request: ContactRequest) {
  return {
    id: request.id,
    kind: request.kind,
    status: statusOf(request),
    applicationId: request.applicationId,
    createdAt: request.createdAt.toISO(),
    expiresAt: request.expiresAt.toISO(),
    message: request.message,
    company: {
      name: request.company.name,
      slug: request.company.slug,
      isHouse: request.company.isHouse,
    },
    // The page of a hidden advert or of a suspended company is not there.
    job: {
      title: request.job.title,
      client: request.job.client,
      path:
        request.job.hiddenAt || request.company.isSuspended || request.job.status === 'draft'
          ? null
          : request.job.path,
      isOpen: request.job.isOpen && !request.job.hiddenAt && !request.company.isSuspended,
    },
    shared: shared(request),
  }
}

/**
 * For the company. `profile` is what its search shows of this person today,
 * or null when it finds them no longer. How a request ended without an
 * answer is not said, and neither is when a no came.
 */
export function serializeForCompany(
  request: ContactRequest,
  profile: { id: string; headline: string | null } | null
) {
  return {
    id: request.id,
    kind: request.kind,
    status: statusOf(request),
    // Empty until a yes, also for somebody who applied before.
    applicationId: request.applicationId,
    createdAt: request.createdAt.toISO(),
    message: request.message,
    job: { id: request.job.id, title: request.job.title },
    profile: profile ? { id: profile.id, headline: profile.headline } : null,
    shared: shared(request),
  }
}

/**
 * What the candidate needs to answer an invitation: the advert's questions,
 * or the application they sent for it before.
 */
export async function serializeInvitationForm(request: ContactRequest, user: User) {
  if (!isInvitation(request.kind)) return null
  const application = await Application.query()
    .where('job_id', request.jobId)
    .where('candidate_id', user.id)
    .first()
  await request.job.load('questions')
  const { job } = request
  return {
    applied: application
      ? {
          id: application.id,
          status: application.status,
          statusLabel: STAGE_LABELS[application.status],
          createdAt: application.createdAt.toISO(),
          // Then a yes brings no other one.
          hasInterview: (await Interview.findBy('applicationId', application.id)) !== null,
        }
      : null,
    questions: job.questions.map(({ id, prompt, kind, required }) => ({
      id,
      prompt,
      kind,
      required,
    })),
    preferences: serializeOwnPreferences(await CandidatePreference.find(user.id)).answers,
    salary: {
      min: job.salaryMin,
      max: job.salaryMax,
      currency: job.salaryCurrency,
      period: job.salaryPeriod,
    },
  }
}

/** On an application: that it came from an invitation, and for what. */
export async function invitationBehind(applicationId: number) {
  const request = await ContactRequest.query()
    .where('application_id', applicationId)
    .where('status', 'accepted')
    .first()
  return request ? { kind: request.kind, invitedAt: request.createdAt.toISO() } : null
}
