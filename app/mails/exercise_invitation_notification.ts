import { BaseMail } from '@adonisjs/mail'
import type { DateTime } from 'luxon'
import { absoluteUrl } from '#services/links'

export default class ExerciseInvitationNotification extends BaseMail {
  subject: string

  constructor(
    private to: string,
    private details: {
      name: string
      job: string
      company: string
      minutes: number
      until: DateTime
      /** Started before and can now be continued. */
      started: boolean
      attemptId: number
    }
  ) {
    super()
    this.subject = details.started
      ? `You can continue your coding exercise for ${details.job}`
      : `${details.company} sent you a coding exercise for ${details.job}`
  }

  prepare() {
    const { until, attemptId, ...details } = this.details
    const data = {
      ...details,
      until: until.toFormat('d LLLL yyyy'),
      url: absoluteUrl(`/exercises/${attemptId}`),
    }
    this.message
      .to(this.to)
      .htmlView('emails/exercise_invitation', data)
      .textView('emails/exercise_invitation_text', data)
  }
}
