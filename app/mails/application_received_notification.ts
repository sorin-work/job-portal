import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

/**
 * The receipt a candidate gets after applying, so there is a record outside
 * the site of what they applied for and when.
 */
export default class ApplicationReceivedNotification extends BaseMail {
  subject: string

  constructor(
    private to: string,
    private data: { name: string; job: string; company: string; applicationId: number }
  ) {
    super()
    this.subject = `Your application for ${data.job} at ${data.company}`
  }

  prepare() {
    const data = { ...this.data, url: absoluteUrl(`/applications/${this.data.applicationId}`) }
    this.message
      .to(this.to)
      .htmlView('emails/application_received', data)
      .textView('emails/application_received_text', data)
  }
}
