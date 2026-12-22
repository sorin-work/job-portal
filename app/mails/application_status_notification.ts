import Application from '#models/application'
import type { ApplicationStatus } from '#models/application'
import type Company from '#models/company'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

const subjects: Partial<Record<ApplicationStatus, (job: string, company: string) => string>> = {
  interview: (job, company) => `${company} would like to interview you for ${job}`,
  offer: (job, company) => `An offer from ${company} for ${job}`,
  hired: (job, company) => `Welcome aboard: ${job} at ${company}`,
  rejected: (job, company) => `Your application for ${job} at ${company}`,
}

export default class ApplicationStatusNotification extends QueuedMail {
  readonly queueName = 'application_status'
  subject: string

  constructor(
    private application: Application,
    private company: Company,
    private status: ApplicationStatus
  ) {
    super()
    const make = subjects[status] ?? ((job: string) => `Update on your application for ${job}`)
    this.subject = make(application.job.title, company.name)
  }

  get userId() {
    return this.application.candidateId
  }

  toQueue() {
    return { applicationId: this.application.id, status: this.status }
  }

  static async fromQueue(data: { applicationId: number; status: ApplicationStatus }) {
    const application = await Application.query()
      .where('id', data.applicationId)
      .preload('job', (q) => q.preload('company'))
      .first()
    // The address is gone with the account.
    if (!application?.candidateEmail) return null
    return new ApplicationStatusNotification(application, application.job.company, data.status)
  }

  prepare() {
    const data = {
      name: this.application.candidateName,
      job: this.application.job.title,
      company: this.company.name,
      status: this.status,
      url: absoluteUrl('/applications'),
    }
    this.message
      .to(this.application.candidateEmail!)
      .htmlView('emails/application_status', data)
      .textView('emails/application_status_text', data)
  }
}
