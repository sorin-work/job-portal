import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ProjectPerson from '#models/project_person'
import { companyWithClient } from '#domain/house'
import { formatCalendarDate } from '#domain/availability'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { onHold, progressFor } from '#services/start_progress'

type News = {
  personId: number
  /** The step whose document was refused; null for something new to do. */
  stepId: number | null
  userId: number
  email: string
  name: string
  company: string
  project: string
  startsOn: string
  /** The title of the step. */
  step: string | null
}

/**
 * To somebody with a place: the team asks for something and they had nothing
 * left to do, or a document was not accepted. The reason is only on the page.
 */
export default class StartNewsNotification extends QueuedMail {
  readonly queueName = 'start_news'
  subject: string

  constructor(private news: News) {
    super()
    this.subject = news.step
      ? `Please hand in another document: ${news.project}`
      : `Something to do before you start: ${news.project}`
  }

  get userId() {
    return this.news.userId
  }

  toQueue() {
    return { personId: this.news.personId, stepId: this.news.stepId }
  }

  /** Null when it is dealt with, taken back, or cannot be done any more. */
  static async about(personId: number, stepId: number | null, trx?: TransactionClientContract) {
    const person = await ProjectPerson.query({ client: trx })
      .where('id', personId)
      .preload('candidate')
      .preload('project', (project) => project.preload('company'))
      .first()
    if (person?.status !== 'placed' || (await onHold(person.project, trx))) return null
    const { withPerson, steps, documents } = await progressFor(person, trx)
    if (!withPerson.length) return null
    const step = steps.find(({ id }) => id === stepId)
    if (stepId !== null && (!step || documents.get(step.id)?.status !== 'refused')) return null
    const { project, candidate } = person
    return new StartNewsNotification({
      personId,
      stepId,
      userId: candidate.id,
      email: candidate.email,
      name: candidate.fullName,
      company: companyWithClient(project.company.name, project.client),
      project: project.title,
      startsOn: person.startsOn ?? project.startsOn,
      step: step?.title ?? null,
    })
  }

  static fromQueue({ personId, stepId }: { personId: number; stepId: number | null }) {
    return StartNewsNotification.about(personId, stepId)
  }

  prepare() {
    const { name, company, project, step, startsOn, personId, stepId } = this.news
    const place = `/project-places/${personId}`
    const data = {
      name,
      company,
      project,
      step,
      startsOn: formatCalendarDate(startsOn),
      url: absoluteUrl(stepId === null ? place : `${place}/steps/${stepId}`),
    }
    this.message
      .to(this.news.email)
      .htmlView('emails/start_news', data)
      .textView('emails/start_news_text', data)
  }
}
