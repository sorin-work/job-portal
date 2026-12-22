import Application from '#models/application'
import { QueuedMail } from '#services/mail_queue'
import { absoluteUrl } from '#services/links'

/**
 * The receipt a candidate gets after applying, so there is a record outside
 * the site of what they applied for and when.
 */
export default class ApplicationReceivedNotification extends QueuedMail {
  readonly queueName = 'application_received'
  subject: string

  constructor(
    private to: string,
    private data: { name: string; job: string; company: string; applicationId: number }
  ) {
    super()
    this.subject = `Your application for ${data.job} at ${data.company}`
  }

  toQueue() {
    return { applicationId: this.data.applicationId }
  }

  static async fromQueue({ applicationId }: { applicationId: number }) {
    const application = await Application.query()
      .where('id', applicationId)
      .preload('job', (q) => q.preload('company'))
      .first()
    if (!application?.candidateEmail) return null
    return new ApplicationReceivedNotification(application.candidateEmail, {
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      applicationId,
    })
  }

  prepare() {
    const data = { ...this.data, url: absoluteUrl(`/applications/${this.data.applicationId}`) }
    this.message
      .to(this.to)
      .htmlView('emails/application_received', data)
      .textView('emails/application_received_text', data)
  }
}
