import Application from '#models/application'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export type ExerciseUpdate = 'finished' | 'unfinished' | 'declined'

const SUBJECTS: Record<ExerciseUpdate, (job: string) => string> = {
  finished: (job) => `A coding exercise for ${job} is finished`,
  unfinished: (job) => `A coding exercise for ${job} stopped early`,
  declined: (job) => `An applicant for ${job} would rather not do the coding exercise`,
}

/**
 * News about an exercise for the team. It names nobody and no result: that
 * stays behind the sign-in.
 */
export default class ExerciseUpdateNotification extends QueuedMail {
  readonly queueName = 'exercise_update'
  subject: string

  constructor(
    private to: string[],
    private job: string,
    private applicationId: number,
    readonly event: ExerciseUpdate
  ) {
    super()
    this.subject = SUBJECTS[event](job)
  }

  toQueue() {
    return { applicationId: this.applicationId, event: this.event }
  }

  static async fromQueue(data: { applicationId: number; event: ExerciseUpdate }) {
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
    return new ExerciseUpdateNotification(team, application.job.title, applicationId, event)
  }

  prepare() {
    const data = {
      job: this.job,
      event: this.event,
      url: absoluteUrl(`/employer/applications/${this.applicationId}/exercise`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/exercise_update', data)
      .textView('emails/exercise_update_text', data)
  }
}
