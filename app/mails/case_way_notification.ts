import type { DateTime } from 'luxon'
import CaseAttempt from '#models/case_attempt'
import { isActive } from '#domain/pipeline'
import type { WayAnswer } from '#domain/written_case'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/**
 * What the company answered to somebody who would rather show their work in
 * another way than with the case. Times for a talk come in an email of their own.
 */
export default class CaseWayNotification extends QueuedMail {
  readonly queueName = 'case_way'
  subject: string

  constructor(
    private to: string,
    private details: {
      userId: number
      name: string
      job: string
      company: string
      answer: WayAnswer
      /** Until when the case can be done, if that is the answer. */
      until: DateTime
      attemptId: number
    }
  ) {
    super()
    this.subject = `${details.company} answered your wish to show your work in another way`
  }

  get userId() {
    return this.details.userId
  }

  toQueue() {
    return { attemptId: this.details.attemptId, answer: this.details.answer }
  }

  static async fromQueue({ attemptId, answer }: { attemptId: number; answer: WayAnswer }) {
    const attempt = await CaseAttempt.query()
      .where('id', attemptId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    const application = attempt?.application
    if (!attempt || !application?.candidateId || !application.candidateEmail) return null
    // Closed, asked again or answered differently since.
    if (!isActive(application.status) || attempt.wayAnswer !== answer) return null
    return new CaseWayNotification(application.candidateEmail, {
      userId: application.candidateId,
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      answer,
      until: attempt.expiresAt,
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
      .htmlView('emails/case_way', data)
      .textView('emails/case_way_text', data)
  }
}
