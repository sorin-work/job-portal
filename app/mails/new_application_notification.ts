import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

export default class NewApplicationNotification extends BaseMail {
  subject: string

  constructor(
    private to: string[],
    private job: { title: string },
    private applicationId: number
  ) {
    super()
    this.subject = `New application for ${job.title}`
  }

  /**
   * No candidate details in the email itself: the name and the CV stay
   * behind the sign-in.
   */
  prepare() {
    const data = {
      job: this.job.title,
      url: absoluteUrl(`/employer/applications/${this.applicationId}`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/new_application', data)
      .textView('emails/new_application_text', data)
  }
}
