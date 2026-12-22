import type ContactRequest from '#models/contact_request'
import { contactStatus } from '#domain/contact_requests'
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
    status: statusOf(request),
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
    status: statusOf(request),
    createdAt: request.createdAt.toISO(),
    message: request.message,
    job: { id: request.job.id, title: request.job.title },
    profile: profile ? { id: profile.id, headline: profile.headline } : null,
    shared: shared(request),
  }
}
