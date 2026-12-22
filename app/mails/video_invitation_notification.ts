import { BaseMail } from '@adonisjs/mail'
import type { DateTime } from 'luxon'
import { absoluteUrl } from '#services/links'

export default class VideoInvitationNotification extends BaseMail {
  subject: string

  constructor(
    private to: string,
    private details: {
      name: string
      job: string
      company: string
      questions: number
      until: DateTime
      requestId: number
    }
  ) {
    super()
    this.subject = `${details.company} has ${details.questions} questions for you about ${details.job}`
  }

  prepare() {
    const { until, requestId, ...details } = this.details
    const data = {
      ...details,
      until: until.toFormat('d LLLL yyyy'),
      url: absoluteUrl(`/video-answers/${requestId}`),
    }
    this.message
      .to(this.to)
      .htmlView('emails/video_invitation', data)
      .textView('emails/video_invitation_text', data)
  }
}
