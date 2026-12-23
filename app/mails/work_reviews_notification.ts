import db from '@adonisjs/lucid/services/db'
import ProjectPerson from '#models/project_person'
import type Project from '#models/project'
import type User from '#models/user'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** Pieces wait for somebody who reviews, or somebody's own work was looked at. */
export type WorkReviewsNews = 'to_review' | 'reviewed'

type News = { person: ProjectPerson; user: User; project: Project; news: WorkReviewsNews }

const SUBJECTS: Record<WorkReviewsNews, string> = {
  to_review: 'Work of others waits for your review',
  reviewed: 'Your work was looked at',
}

/**
 * To people with a place in the project. No remark and no number is in it: those
 * are on the page, next to what they are about.
 */
export default class WorkReviewsNotification extends QueuedMail {
  readonly queueName = 'work_reviews'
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

  static async fromQueue({ personId, news }: { personId: number; news: WorkReviewsNews }) {
    const person = await ProjectPerson.query()
      .where('id', personId)
      .preload('candidate')
      .preload('project')
      .first()
    if (!person) return null
    if (news === 'to_review') {
      // Reviewed since, or given to somebody else.
      const open = await db
        .from('work_reviews')
        .where('reviewer_person_id', person.id)
        .whereNull('sent_at')
        .first()
      if (!open || person.status !== 'placed') return null
    }
    const { project, candidate: user } = person
    return new WorkReviewsNotification({ person, user, project, news })
  }

  prepare() {
    const { person, user, project, news } = this.data
    const data = {
      name: user.fullName,
      project: project.title,
      news,
      url: absoluteUrl(`/project-places/${person.id}/work`),
    }
    this.message
      .to(user.email)
      .htmlView('emails/work_reviews', data)
      .textView('emails/work_reviews_text', data)
  }
}
