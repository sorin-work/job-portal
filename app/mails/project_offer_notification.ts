import type Company from '#models/company'
import type Project from '#models/project'
import ProjectPerson from '#models/project_person'
import type User from '#models/user'
import { formatCalendarDate } from '#domain/availability'
import { companyWithClient } from '#domain/house'
import { formatPeriod } from '#domain/projects'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

type Offer = { person: ProjectPerson; user: User; project: Project; company: Company }

/**
 * A company offers somebody a place in a project. The description is only on
 * the page, so that nobody sends text of their own through our mail.
 */
export default class ProjectOfferNotification extends QueuedMail {
  readonly queueName = 'project_offer'
  subject: string

  constructor(private offer: Offer) {
    super()
    this.subject = `${offer.company.name} offers you a place: ${offer.project.title}`
  }

  get userId() {
    return this.offer.user.id
  }

  toQueue() {
    const { id, offers } = this.offer.person
    return { personId: id, offers }
  }

  static async fromQueue(data: { personId: number; offers: number }) {
    const person = await ProjectPerson.query()
      .where('id', data.personId)
      .preload('candidate')
      .preload('project', (project) => project.preload('company'))
      .first()
    // Answered, taken back or offered anew since.
    if (person?.statusNow !== 'offered' || person.offers !== data.offers) return null
    const { project, candidate: user } = person
    if (project.state !== 'open' || project.company.isSuspended) return null
    return new ProjectOfferNotification({ person, user, project, company: project.company })
  }

  prepare() {
    const { person, user, project, company } = this.offer
    const data = {
      name: user.fullName,
      company: companyWithClient(company.name, project.client),
      project: project.title,
      period: formatPeriod(project.period),
      startsOn: person.startsOn ? formatCalendarDate(person.startsOn) : null,
      answerBy: formatCalendarDate(person.answerBy!),
      url: absoluteUrl(`/project-places/${person.id}`),
    }
    this.message
      .to(user.email)
      .htmlView('emails/project_offer', data)
      .textView('emails/project_offer_text', data)
  }
}
