import Application from '#models/application'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { mailAddressesOf } from '#services/company_people'

export type InterviewUpdate = 'finished' | 'unfinished' | 'person'

const SUBJECTS: Record<InterviewUpdate, (job: string) => string> = {
  finished: (job) => `An interview for ${job} is finished`,
  unfinished: (job) => `An interview for ${job} stopped early`,
  person: (job) => `An applicant for ${job} would rather talk to a person`,
}

/**
 * News about an interview for the team. Like the email about a new
 * application it names nobody: that stays behind the sign-in.
 */
export default class InterviewUpdateNotification extends QueuedMail {
  readonly queueName = 'interview_update'
  subject: string

  constructor(
    private to: string[],
    private job: string,
    private applicationId: number,
    readonly event: InterviewUpdate
  ) {
    super()
    this.subject = SUBJECTS[event](job)
  }

  toQueue() {
    return { applicationId: this.applicationId, event: this.event }
  }

  static async fromQueue(data: { applicationId: number; event: InterviewUpdate }) {
    const { applicationId, event } = data
    const application = await Application.query()
      .where('id', applicationId)
      .whereNull('anonymised_at')
      .preload('job')
      .first()
    const team = application
      ? await mailAddressesOf(application.job.companyId, 'interviews', { about: { applicationId } })
      : []
    if (!application || !team.length) return null
    return new InterviewUpdateNotification(team, application.job.title, applicationId, event)
  }

  prepare() {
    const data = {
      job: this.job,
      event: this.event,
      url: absoluteUrl(`/employer/applications/${this.applicationId}`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/interview_update', data)
      .textView('emails/interview_update_text', data)
  }
}
