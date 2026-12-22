import { DateTime } from 'luxon'
import VideoRequest from '#models/video_request'
import { isActive } from '#domain/pipeline'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export default class VideoInvitationNotification extends QueuedMail {
  readonly queueName = 'video_invitation'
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

  toQueue() {
    return { requestId: this.details.requestId }
  }

  static async fromQueue({ requestId }: { requestId: number }) {
    const request = await VideoRequest.query()
      .where('id', requestId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    // Answered, closed or run out since: then nobody has to be asked any more.
    if (!request || request.sentAt || request.expiresAt <= DateTime.now()) return null
    const { application } = request
    if (!application.candidateEmail || !isActive(application.status)) return null
    return new VideoInvitationNotification(application.candidateEmail, {
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      questions: request.questions.length,
      until: request.expiresAt,
      requestId,
    })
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
