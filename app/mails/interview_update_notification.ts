import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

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
export default class InterviewUpdateNotification extends BaseMail {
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
