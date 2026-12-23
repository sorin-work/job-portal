import type Company from '#models/company'
import type Project from '#models/project'
import ProjectPerson from '#models/project_person'
import type User from '#models/user'
import { companyWithClient } from '#domain/house'
import { formatPeriod, type PlaceStatus } from '#domain/projects'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** What the company did that the person has to know about. */
export type ProjectNews =
  'new_dates' | 'place_ended' | 'offer_ended' | 'list_ended' | 'project_closed'

type News = {
  person: ProjectPerson
  user: User
  project: Project
  company: Company
  news: ProjectNews
}

const SUBJECTS: Record<ProjectNews, string> = {
  new_dates: 'New dates',
  place_ended: 'Your place has ended',
  offer_ended: 'The offer of a place was taken back',
  list_ended: 'You are not on the waiting list any more',
  project_closed: 'No more places',
}

const IN_IT: PlaceStatus[] = ['offered', 'placed', 'waiting']

export default class ProjectNewsNotification extends QueuedMail {
  readonly queueName = 'project_news'
  subject: string

  constructor(private data: News) {
    super()
    this.subject = `${SUBJECTS[data.news]}: ${data.project.title}`
  }

  get userId() {
    return this.data.user.id
  }

  toQueue() {
    return { personId: this.data.person.id, news: this.data.news }
  }

  static async fromQueue({ personId, news }: { personId: number; news: ProjectNews }) {
    const person = await ProjectPerson.query()
      .where('id', personId)
      .preload('candidate')
      .preload('project', (project) => project.preload('company'))
      .first()
    if (!person) return null
    // Left since, or offered a place again.
    const stillTrue =
      news === 'new_dates' ? IN_IT.includes(person.statusNow) : person.status === 'removed'
    if (!stillTrue) return null
    const { project, candidate: user } = person
    return new ProjectNewsNotification({ person, user, project, company: project.company, news })
  }

  prepare() {
    const { person, user, project, company, news } = this.data
    const data = {
      name: user.fullName,
      company: companyWithClient(company.name, project.client),
      project: project.title,
      period: formatPeriod(project.period),
      news,
      url: absoluteUrl(`/project-places/${person.id}`),
    }
    this.message
      .to(user.email)
      .htmlView('emails/project_news', data)
      .textView('emails/project_news_text', data)
  }
}
