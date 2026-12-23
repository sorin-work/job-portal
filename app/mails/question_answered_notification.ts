import type Job from '#models/job'
import type User from '#models/user'
import AdvertQuestion from '#models/advert_question'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** To whoever asked, with the answer of the team. */
export default class QuestionAnsweredNotification extends QueuedMail {
  readonly queueName = 'question_answered'
  subject: string

  constructor(
    private asker: User,
    private job: Job,
    private question: AdvertQuestion
  ) {
    super()
    this.subject = `${job.company.name} answered your question about ${job.title}`
  }

  get userId() {
    return this.asker.id
  }

  toQueue() {
    return { questionId: this.question.id }
  }

  static async fromQueue({ questionId }: { questionId: number }) {
    const question = await AdvertQuestion.query()
      .where('id', questionId)
      .preload('asker')
      .preload('job', (q) => q.preload('company'))
      .first()
    if (!question?.answeredAt) return null
    const { job, asker } = question
    // The page it leads to is not there for them.
    if (job.hiddenAt || job.company.isSuspended) return null
    return new QuestionAnsweredNotification(asker, job, question)
  }

  prepare() {
    const data = {
      name: this.asker.fullName,
      job: this.job.title,
      company: this.job.company.name,
      question: this.question.question,
      answer: this.question.answer,
      url: absoluteUrl(`${this.job.path}#questions`),
    }
    this.message
      .to(this.asker.email)
      .htmlView('emails/question_answered', data)
      .textView('emails/question_answered_text', data)
  }
}
