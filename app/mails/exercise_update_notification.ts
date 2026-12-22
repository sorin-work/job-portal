import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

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
export default class ExerciseUpdateNotification extends BaseMail {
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
