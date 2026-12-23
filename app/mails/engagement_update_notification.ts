import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Engagement from '#models/engagement'
import Application from '#models/application'
import { formatCalendarDate } from '#domain/availability'
import { formatMinutes, formatRate } from '#domain/hourly_pay'
import { companyWithClient } from '#domain/house'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

type Update = 'started' | 'changed' | 'removed'

const subjects: Record<Update, (title: string, company: string) => string> = {
  started: (title, company) => `Your work for ${company}: ${title}`,
  changed: (title, company) => `${company} changed your engagement: ${title}`,
  removed: (title, company) => `${company} removed an engagement: ${title}`,
}

/**
 * Tells a contractor what the company entered or changed. The terms are those
 * of the moment it is sent, so of two quick changes nobody gets the old one.
 */
export default class EngagementUpdateNotification extends QueuedMail {
  readonly queueName = 'engagement_update'
  subject: string

  constructor(
    private what: Update,
    private to: { id: number; email: string; name: string },
    private engagement: {
      id: number
      applicationId: number
      title: string
      company: string
      terms: string[]
    }
  ) {
    super()
    this.subject = subjects[what](engagement.title, engagement.company)
  }

  get userId() {
    return this.to.id
  }

  toQueue() {
    const { id, applicationId } = this.engagement
    return { what: this.what, engagementId: id, applicationId }
  }

  /** `application`, `company` and `rates` have to be loaded. */
  static async about(engagement: Engagement, what: Update, trx?: TransactionClientContract) {
    const application = await withPeople(engagement.applicationId, trx)
    const { candidate, job } = application
    return new EngagementUpdateNotification(
      what,
      { id: candidate.id, email: candidate.email, name: candidate.fullName },
      {
        id: engagement.id,
        applicationId: application.id,
        title: what === 'removed' ? job.title : engagement.title,
        company: companyWithClient(job.company.name, job.client),
        terms: what === 'removed' ? [] : termsOf(engagement),
      }
    )
  }

  static async fromQueue(data: { what: Update; engagementId: number; applicationId: number }) {
    if (data.what === 'removed') {
      const { candidate, job, id } = await withPeople(data.applicationId)
      if (!candidate) return null
      return new EngagementUpdateNotification(
        'removed',
        { id: candidate.id, email: candidate.email, name: candidate.fullName },
        {
          id: data.engagementId,
          applicationId: id,
          title: job.title,
          company: companyWithClient(job.company.name, job.client),
          terms: [],
        }
      )
    }
    const engagement = await Engagement.query()
      .where('id', data.engagementId)
      .whereNotNull('contractor_id')
      .preload('rates')
      .first()
    return engagement && EngagementUpdateNotification.about(engagement, data.what)
  }

  prepare() {
    const { id, title, company, terms } = this.engagement
    const data = {
      name: this.to.name,
      what: this.what,
      title,
      company,
      terms,
      url: absoluteUrl(this.what === 'removed' ? '/work' : `/work/${id}`),
    }
    this.message
      .to(this.to.email)
      .htmlView('emails/engagement_update', data)
      .textView('emails/engagement_update_text', data)
  }
}

function withPeople(applicationId: number, trx?: TransactionClientContract) {
  return Application.query(trx ? { client: trx } : undefined)
    .where('id', applicationId)
    .preload('candidate')
    .preload('job', (q) => q.preload('company'))
    .firstOrFail()
}

function termsOf(engagement: Engagement) {
  const { rates, currency, startsOn, endsOn, weeklyLimitMinutes } = engagement
  return [
    ...rates.map(({ rate, startsOn: from }) =>
      rates.length > 1
        ? `${formatRate(rate, currency)} from ${formatCalendarDate(from)}`
        : formatRate(rate, currency)
    ),
    `Up to ${formatMinutes(weeklyLimitMinutes)} hours a week`,
    `First day: ${formatCalendarDate(startsOn)}`,
    `Last day: ${endsOn ? formatCalendarDate(endsOn) : 'no end date'}`,
  ]
}
