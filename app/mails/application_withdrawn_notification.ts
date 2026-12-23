import Application from '#models/application'
import { QueuedMail } from '#services/mail_queue'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'

export default class ApplicationWithdrawnNotification extends QueuedMail {
  readonly queueName = 'application_withdrawn'
  subject: string

  constructor(
    private to: string[],
    private job: { title: string },
    private applicationId: number
  ) {
    super()
    this.subject = `An application for ${job.title} was withdrawn`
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
    return new ApplicationWithdrawnNotification(team, application.job, applicationId)
  }

  /** It has no template to read it from. */
  get path() {
    return `/employer/applications/${this.applicationId}`
  }

  prepare() {
    const url = absoluteUrl(this.path)
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .html(
        `<p>A candidate withdrew their application for <strong>${this.job.title.replace(/[<>&"]/g, '')}</strong>.</p><p><a href="${url}">Open the application</a></p>`
      )
      .text(`A candidate withdrew their application for ${this.job.title}.\n\n${url}\n`)
  }
}
