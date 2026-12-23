import type Application from '#models/application'
import Interview from '#models/interview'
import { judgementOf } from '#services/interview_judgement'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** The company showed how the interview was judged, or answered a request about it. */
export type JudgementEvent = 'released' | 'answered'

/** To the candidate. What the company wrote is on the page only. */
export default class InterviewJudgementNotification extends QueuedMail {
  readonly queueName = 'interview_judgement'
  subject: string

  constructor(
    private application: Application,
    private interviewId: number,
    readonly event: JudgementEvent
  ) {
    super()
    const { title, company } = application.job
    this.subject =
      event === 'released'
        ? `${company.name} shows you how your interview for ${title} was judged`
        : `${company.name} looked at your interview for ${title} again`
  }

  get userId() {
    return this.application.candidateId
  }

  toQueue() {
    return { interviewId: this.interviewId, event: this.event }
  }

  static async fromQueue({ interviewId, event }: { interviewId: number; event: JudgementEvent }) {
    const interview = await Interview.query()
      .where('id', interviewId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    if (!interview?.application?.candidateEmail) return null
    const { application } = interview
    // Continued since: then there is nothing to read at the moment.
    const judgement = await judgementOf(application, interview)
    if (!(event === 'released' ? judgement?.card : judgement?.request?.answeredAt)) return null
    return new InterviewJudgementNotification(application, interviewId, event)
  }

  prepare() {
    const data = {
      name: this.application.candidateName,
      job: this.application.job.title,
      company: this.application.job.company.name,
      event: this.event,
      url: absoluteUrl(`/interviews/${this.interviewId}/judgement`),
    }
    this.message
      .to(this.application.candidateEmail!)
      .htmlView('emails/interview_judgement', data)
      .textView('emails/interview_judgement_text', data)
  }
}
