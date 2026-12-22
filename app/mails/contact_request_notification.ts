import { BaseMail } from '@adonisjs/mail'
import { isInvitation, type RequestKind } from '#domain/contact_requests'
import { absoluteUrl } from '#services/links'

/**
 * A company that found somebody in the talent pool would like to talk, or
 * invites them to apply. What they wrote is on
 * the page and not in here, so nobody can use our mail to send their own
 * text to strangers.
 */
export default class ContactRequestNotification extends BaseMail {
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
