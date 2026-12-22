import { BaseMail } from '@adonisjs/mail'
import type { DateTime } from 'luxon'
import { absoluteUrl } from '#services/links'

export default class InterviewInvitationNotification extends BaseMail {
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
      interviewId: number
    }
  ) {
    super()
    this.subject = details.started
      ? `You can continue your interview for ${details.job}`
      : `${details.company} invites you to a written interview for ${details.job}`
  }

  prepare() {
    const { until, interviewId, ...details } = this.details
    const data = {
      ...details,
      until: until.toFormat('d LLLL yyyy'),
      url: absoluteUrl(`/interviews/${interviewId}`),
    }
    this.message
      .to(this.to)
      .htmlView('emails/interview_invitation', data)
      .textView('emails/interview_invitation_text', data)
  }
}
