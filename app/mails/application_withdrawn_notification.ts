import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

export default class ApplicationWithdrawnNotification extends BaseMail {
  subject: string

  constructor(
    private to: string[],
    private job: { title: string },
    private applicationId: number
  ) {
    super()
    this.subject = `An application for ${job.title} was withdrawn`
  }

  prepare() {
    const url = absoluteUrl(`/employer/applications/${this.applicationId}`)
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .html(
        `<p>A candidate withdrew their application for <strong>${this.job.title.replace(/[<>&"]/g, '')}</strong>.</p><p><a href="${url}">Open the application</a></p>`
      )
      .text(`A candidate withdrew their application for ${this.job.title}.\n\n${url}\n`)
  }
}
