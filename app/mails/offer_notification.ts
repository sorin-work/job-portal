import type Application from '#models/application'
import Offer from '#models/offer'
import { formatCalendarDate } from '#domain/availability'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** What the candidate is told. `sent` is any version, the first or a later one. */
export type OfferNews = 'sent' | 'reminder' | 'withdrawn' | 'called_off' | 'accepted'

const SUBJECTS: Record<OfferNews, (job: string, company: string) => string> = {
  sent: (job, company) => `${company} makes you an offer for ${job}`,
  reminder: (job, company) => `The offer from ${company} for ${job} ends soon`,
  withdrawn: (job, company) => `${company} has withdrawn its offer for ${job}`,
  called_off: (job, company) => `${company} has called off the offer for ${job}`,
  accepted: (job, company) => `You accepted the offer from ${company} for ${job}`,
}

/** The status the offer has to have still, or the email is pointless by now. */
const STATUS = {
  sent: 'sent',
  reminder: 'sent',
  withdrawn: 'withdrawn',
  called_off: 'called_off',
  accepted: 'accepted',
} as const

/**
 * About an offer, for the candidate. The terms are not in it: they are read
 * after signing in, where they are always the ones that count.
 */
export default class OfferNotification extends QueuedMail {
  readonly queueName = 'offer'
  subject: string

  constructor(
    private to: string,
    private news: OfferNews,
    private offer: Offer,
    private application: Application
  ) {
    super()
    this.subject = SUBJECTS[news](application.job.title, application.job.company.name)
  }

  get userId() {
    return this.application.candidateId
  }

  toQueue() {
    return { offerId: this.offer.id, news: this.news }
  }

  static async fromQueue({ offerId, news }: { offerId: number; news: OfferNews }) {
    const offer = await Offer.query()
      .where('id', offerId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    if (!offer?.application.candidateEmail || offer.status !== STATUS[news]) return null
    if (offer.status === 'sent' && offer.expiresAt!.toJSDate() <= new Date()) return null
    if (news === 'withdrawn' && offer.withdrawnBecause !== 'company') return null
    return new OfferNotification(offer.application.candidateEmail, news, offer, offer.application)
  }

  prepare() {
    const { job, candidateName } = this.application
    const data = {
      news: this.news,
      name: candidateName,
      job: job.title,
      company: job.company.name,
      isNewVersion: (this.offer.version ?? 1) > 1,
      until: formatCalendarDate(this.offer.terms.validUntil),
      url: absoluteUrl(`/offers/${this.offer.id}`),
    }
    this.message.to(this.to).htmlView('emails/offer', data).textView('emails/offer_text', data)
  }
}
