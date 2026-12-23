import type { DateTime } from 'luxon'
import Interview from '#models/interview'
import type { PersonAnswer } from '#domain/adjustments'
import { isActive } from '#domain/pipeline'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/**
 * What the company answered to somebody who would rather talk to a person,
 * for the candidate. Times for a talk come in an email of their own.
 */
export default class PersonAnswerNotification extends QueuedMail {
  readonly queueName = 'person_answer'
  subject: string

  constructor(
    private to: string,
    private details: {
      userId: number
      name: string
      job: string
      company: string
      answer: PersonAnswer
      /** Until when the interview can be taken, if that is the answer. */
      until: DateTime
      interviewId: number
    }
  ) {
    super()
    this.subject = `${details.company} answered your wish to talk to a person`
  }

  get userId() {
    return this.details.userId
  }

  toQueue() {
    return { interviewId: this.details.interviewId, answer: this.details.answer }
  }

  static async fromQueue({ interviewId, answer }: { interviewId: number; answer: PersonAnswer }) {
    const interview = await Interview.query()
      .where('id', interviewId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    const application = interview?.application
    if (!interview || !application?.candidateId || !application.candidateEmail) return null
    // Closed, asked again or answered differently since.
    if (!isActive(application.status) || interview.personAnswer !== answer) return null
    return new PersonAnswerNotification(application.candidateEmail, {
      userId: application.candidateId,
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      answer,
      until: interview.expiresAt,
      interviewId,
    })
  }

  prepare() {
    const { name, job, company, answer, until, interviewId } = this.details
    const data = {
      name,
      job,
      company,
      answer,
      until: until.toFormat('d LLLL yyyy'),
      url: absoluteUrl(`/interviews/${interviewId}`),
    }
    this.message
      .to(this.to)
      .htmlView('emails/person_answer', data)
      .textView('emails/person_answer_text', data)
  }
}
