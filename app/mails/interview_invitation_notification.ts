import type { DateTime } from 'luxon'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export default class InterviewInvitationNotification extends QueuedMail {
  readonly queueName = 'interview_invitation'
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

  toQueue() {
    return { interviewId: this.details.interviewId }
  }

  static async fromQueue({ interviewId }: { interviewId: number }) {
    const interview = await Interview.query()
      .where('id', interviewId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    const application = interview?.application
    if (!interview || !application?.candidateEmail) return null
    if (interview.status !== 'invited' && interview.status !== 'active') return null
    const guide = interview.guide ?? (await InterviewGuide.findBy('jobId', application.jobId))
    if (!guide) return null
    return new InterviewInvitationNotification(application.candidateEmail, {
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      minutes: guide.minutes,
      until: interview.expiresAt,
      started: interview.startedAt !== null,
      interviewId,
    })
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
