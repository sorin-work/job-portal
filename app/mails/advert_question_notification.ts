import type Job from '#models/job'
import AdvertQuestion from '#models/advert_question'
import { questionState } from '#domain/advert_questions'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** To the team. It has the question, and not a word about who asks. */
export default class AdvertQuestionNotification extends QueuedMail {
  readonly queueName = 'advert_question'
  subject: string

  constructor(
    private to: string[],
    private job: Job,
    private question: AdvertQuestion
  ) {
    super()
    this.subject = `Somebody has a question about ${job.title}`
  }

  /** Whoever asked: while it waits, it goes with their account. Nobody else reads it. */
  get userId() {
    return this.question.askerId
  }

  toQueue() {
    return { questionId: this.question.id }
  }

  static async fromQueue({ questionId }: { questionId: number }) {
    const question = await AdvertQuestion.query()
      .where('id', questionId)
      .preload('job', (q) => q.preload('company'))
      .first()
    if (!question) return null
    const { job } = question
    if (job.hiddenAt || job.company.isSuspended) return null
    if (questionState(question, job.isOpen) !== 'open') return null
    const team = await mailAddressesOf(job.companyId, 'adverts', { jobId: job.id })
    return team.length ? new AdvertQuestionNotification(team, job, question) : null
  }

  prepare() {
    const data = {
      job: this.job.title,
      question: this.question.question,
      url: absoluteUrl(`/employer/jobs/${this.job.id}/questions`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/advert_question', data)
      .textView('emails/advert_question_text', data)
  }
}
