import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

/**
 * Tells the team that answers are there. It names nobody, and does not say
 * whether they are on video or in writing: that makes no difference.
 */
export default class VideoAnswersSentNotification extends BaseMail {
  subject: string

  constructor(
    private to: string[],
    private job: string,
    private applicationId: number
  ) {
    super()
    this.subject = `An applicant for ${job} answered your questions`
  }

  prepare() {
    const data = {
      job: this.job,
      url: absoluteUrl(`/employer/applications/${this.applicationId}`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/video_answers_sent', data)
      .textView('emails/video_answers_sent_text', data)
  }
}
