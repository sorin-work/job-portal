import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

/**
 * A company from the talent pool would like to talk. What they wrote is on
 * the page and not in here, so nobody can use our mail to send their own
 * text to strangers.
 */
export default class ContactRequestNotification extends BaseMail {
  subject: string

  constructor(
    private to: string,
    private data: { name: string; company: string; job: string; days: number; requestId: number }
  ) {
    super()
    this.subject = `${data.company} would like to talk to you about ${data.job}`
  }

  prepare() {
    const data = {
      ...this.data,
      url: absoluteUrl(`/contact-requests/${this.data.requestId}`),
      settingsUrl: absoluteUrl('/profile/visibility'),
    }
    this.message
      .to(this.to)
      .htmlView('emails/contact_request', data)
      .textView('emails/contact_request_text', data)
  }
}
