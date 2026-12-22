import ContactRequest from '#models/contact_request'
import { CONTACT_LIMITS, isInvitation, type RequestKind } from '#domain/contact_requests'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/**
 * A company that found somebody in the talent pool would like to talk, or
 * invites them to apply. What they wrote is on
 * the page and not in here, so nobody can use our mail to send their own
 * text to strangers.
 */
export default class ContactRequestNotification extends QueuedMail {
  readonly queueName = 'contact_request'
  subject: string

  constructor(
    private to: string,
    private data: {
      name: string
      company: string
      job: string
      kind: RequestKind
      days: number
      requestId: number
    }
  ) {
    super()
    this.subject = isInvitation(data.kind)
      ? `${data.company} invites you to apply: ${data.job}`
      : `${data.company} would like to talk to you about ${data.job}`
  }

  toQueue() {
    return { requestId: this.data.requestId }
  }

  static async fromQueue({ requestId }: { requestId: number }) {
    const request = await ContactRequest.query()
      .where('id', requestId)
      .preload('candidate')
      .preload('company')
      .preload('job')
      .first()
    // Answered or over, such as after switching the talent pool off.
    if (request?.status !== 'pending') return null
    return new ContactRequestNotification(request.candidate.email, {
      name: request.candidate.fullName,
      company: request.company.name,
      job: request.job.title,
      kind: request.kind,
      days: CONTACT_LIMITS.answerDays,
      requestId,
    })
  }

  prepare() {
    const data = {
      ...this.data,
      invitation: isInvitation(this.data.kind),
      interview: this.data.kind === 'interview',
      url: absoluteUrl(`/contact-requests/${this.data.requestId}`),
      settingsUrl: absoluteUrl('/profile/visibility'),
    }
    this.message
      .to(this.to)
      .htmlView('emails/contact_request', data)
      .textView('emails/contact_request_text', data)
  }
}
