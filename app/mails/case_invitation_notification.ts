import type { DateTime } from 'luxon'
import CaseAttempt from '#models/case_attempt'
import WrittenCase from '#models/written_case'
import { isActive } from '#domain/pipeline'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export default class CaseInvitationNotification extends QueuedMail {
  readonly queueName = 'case_invitation'
  subject: string

  constructor(
    private to: string,
    private details: {
      userId: number
      name: string
      job: string
      company: string
      /** The usual limit. */
      minutes: number
      until: DateTime
      /** Started before and can now be continued. */
      started: boolean
      attemptId: number
    }
  ) {
    super()
    this.subject = details.started
      ? `You can continue your case for ${details.job}`
      : `${details.company} sent you a case to work through for ${details.job}`
  }

  get userId() {
    return this.details.userId
  }

  toQueue() {
    return { attemptId: this.details.attemptId }
  }

  static async fromQueue({ attemptId }: { attemptId: number }) {
    const attempt = await CaseAttempt.query()
      .where('id', attemptId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    const application = attempt?.application
    if (!attempt || !application?.candidateId || !application.candidateEmail) return null
    // Handed in, closed or declined since: then nobody has to be asked any more.
    if (attempt.status !== 'invited' && attempt.status !== 'active') return null
    if (!isActive(application.status)) return null
    const task = attempt.task ?? (await WrittenCase.findBy('jobId', application.jobId))
    if (!task) return null
    return new CaseInvitationNotification(application.candidateEmail, {
      userId: application.candidateId,
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      minutes: task.minutes,
      until: attempt.expiresAt,
      started: attempt.startedAt !== null,
      attemptId,
    })
  }

  prepare() {
    const { until, attemptId, userId, ...details } = this.details
    const data = {
      ...details,
      until: until.toFormat('d LLLL yyyy'),
      url: absoluteUrl(`/cases/${attemptId}`),
    }
    this.message
      .to(this.to)
      .htmlView('emails/case_invitation', data)
      .textView('emails/case_invitation_text', data)
  }
}
