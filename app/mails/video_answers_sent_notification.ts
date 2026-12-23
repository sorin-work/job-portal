import Application from '#models/application'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/**
 * Tells the team that answers are there. It names nobody, and does not say
 * whether they are on video or in writing: that makes no difference.
 */
export default class VideoAnswersSentNotification extends QueuedMail {
  readonly queueName = 'video_answers_sent'
  subject: string

  constructor(
    private to: string[],
    private job: string,
    private applicationId: number
  ) {
    super()
    this.subject = `An applicant for ${job} answered your questions`
  }

  toQueue() {
    return { applicationId: this.applicationId }
  }

  static async fromQueue({ applicationId }: { applicationId: number }) {
    const application = await Application.query()
      .where('id', applicationId)
      .whereNull('anonymised_at')
      .preload('job')
      .first()
    const team = application
      ? await mailAddressesOf(application.job.companyId, 'interviews', { about: { applicationId } })
      : []
    if (!application || !team.length) return null
    return new VideoAnswersSentNotification(team, application.job.title, applicationId)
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
