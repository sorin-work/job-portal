import Application from '#models/application'
import { QueuedMail } from '#services/mail_queue'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'

export default class NewApplicationNotification extends QueuedMail {
  readonly queueName = 'new_application'
  subject: string

  constructor(
    private to: string[],
    private job: { title: string },
    private applicationId: number
  ) {
    super()
    this.subject = `New application for ${job.title}`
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
      ? await mailAddressesOf(application.job.companyId, 'applications', {
          about: { applicationId },
        })
      : []
    if (!application || !team.length) return null
    const message = new NewApplicationNotification(team, application.job, applicationId)
    // A colleague was there first, or it was withdrawn.
    message.settled = application.status !== 'new'
    return message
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
