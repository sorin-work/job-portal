import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

export default class AdvertEndingNotification extends BaseMail {
  subject: string

  constructor(
    private to: string[],
    private job: { id: number; title: string; endsOn: string; applicants: number }
  ) {
    super()
    this.subject = `"${job.title}" ends on ${job.endsOn}`
  }

  prepare() {
    const data = { ...this.job, url: absoluteUrl(`/employer/jobs/${this.job.id}/edit`) }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/advert_ending', data)
      .textView('emails/advert_ending_text', data)
  }
}
