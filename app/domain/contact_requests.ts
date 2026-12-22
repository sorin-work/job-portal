/**
 * A company asks somebody from the talent pool about one advert, to talk or
 * to apply, and the candidate says yes or no.
 */

export type ContactStatus = 'pending' | 'accepted' | 'declined' | 'ended'

/**
 * What the company asks for: a talk, an application, or an application with
 * the advert's written interview right after it.
 */
export const REQUEST_KINDS = ['talk', 'apply', 'interview'] as const
export type RequestKind = (typeof REQUEST_KINDS)[number]

/** A yes to an invitation is an application; a yes to a talk is not. */
export function isInvitation(kind: RequestKind) {
  return kind !== 'talk'
}

export const REQUEST_KIND_LABELS: Record<RequestKind, string> = {
  talk: 'asked to talk',
  apply: 'invited to apply',
  interview: 'invited to apply and interview',
}

export const CONTACT_LIMITS = {
  /** Requests of one company within 24 hours, whoever of the team sends them. */
  perDay: 20,
  /** Days the candidate has to answer. */
  answerDays: 14,
  /** Days a company has to leave somebody alone after a no. */
  quietDays: 180,
  message: 1000,
} as const

const DAY = 86_400_000

type Request = { status: ContactStatus; expiresAt: Date }

/**
 * The status now. The scheduler writes "ended" some time after the last
 * day; until then the date decides.
 */
export function contactStatus(request: Request, now: Date): ContactStatus {
  return request.status === 'pending' && request.expiresAt <= now ? 'ended' : request.status
}

/** For the candidate, who may know everything. */
export const CONTACT_LABELS: Record<ContactStatus, string> = {
  pending: 'Waiting for your answer',
  accepted: 'You said yes',
  declined: 'You said no',
  ended: 'Ended without an answer',
}

/**
 * For the company. "No answer" covers every other end: it ran out, or the
 * candidate switched the pool off or hides from this company now. Which of
 * them is not the company's business.
 */
export const COMPANY_CONTACT_LABELS: Record<ContactStatus, string> = {
  pending: 'Waiting for an answer',
  accepted: 'Said yes',
  declined: 'Not interested',
  ended: 'No answer',
}

export type EarlierRequest = Request & { jobId: number; answeredAt: Date | null }

/**
 * Why this company may not ask this candidate about this advert, or null.
 *
 * - one request per advert, answered or not: asking again is nagging
 * - after a no, no request about any advert for `quietDays`
 * - after a yes the company has the contact details and can use those
 */
export function askProblem(
  earlier: EarlierRequest[],
  jobId: number | null,
  now: Date
): string | null {
  if (earlier.some((request) => request.status === 'accepted')) {
    return 'You have their contact details already. See your contact requests.'
  }
  const quiet = quietUntil(earlier)
  if (quiet && quiet > now) {
    return `They are not interested. You can ask about another advert from ${quiet.toISOString().slice(0, 10)}.`
  }
  if (jobId !== null && earlier.some((request) => request.jobId === jobId)) {
    return 'Your company asked them about this advert already.'
  }
  return null
}

function quietUntil(earlier: EarlierRequest[]): Date | null {
  const answers = earlier
    .filter((request) => request.status === 'declined' && request.answeredAt)
    .map((request) => request.answeredAt!.getTime())
  return answers.length ? new Date(Math.max(...answers) + CONTACT_LIMITS.quietDays * DAY) : null
}
