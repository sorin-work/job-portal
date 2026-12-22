import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

/**
 * Tells the team that somebody said yes. As with applications, who it is
 * stays behind the sign-in.
 */
export default class ContactAcceptedNotification extends BaseMail {
  subject: string

  constructor(
    private to: string[],
    private job: string
  ) {
    super()
    this.subject = `Someone would like to talk about ${job}`
  }

  prepare() {
    const data = { job: this.job, url: absoluteUrl('/employer/contact-requests') }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/contact_accepted', data)
      .textView('emails/contact_accepted_text', data)
  }
}
