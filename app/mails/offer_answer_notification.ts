import Offer from '#models/offer'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

const ANSWERS = {
  accepted: 'accepted your offer',
  declined: 'declined your offer',
  expired: 'did not answer your offer in time',
} as const
type Answer = keyof typeof ANSWERS

const isAnswer = (status: string): status is Answer => Object.hasOwn(ANSWERS, status)

/** Tells the team how an offer ended. It names nobody and gives no reason: both are in the app. */
export default class OfferAnswerNotification extends QueuedMail {
  readonly queueName = 'offer_answer'
  subject: string
  #answer: Answer

  constructor(
    private to: string[],
    private job: string,
    private offer: Offer
  ) {
    super()
    if (!isAnswer(offer.status)) throw new Error(`no answer: ${offer.status}`)
    this.#answer = offer.status
    this.subject = `An applicant for ${job} ${ANSWERS[this.#answer]}`
  }

  toQueue() {
    return { offerId: this.offer.id }
  }

  static async fromQueue({ offerId }: { offerId: number }) {
    const offer = await Offer.query()
      .where('id', offerId)
      .preload('application', (q) => q.preload('job'))
      .first()
    if (!offer || !isAnswer(offer.status) || offer.application.anonymisedAt) return null
    const { job } = offer.application
    const team = await mailAddressesOf(job.companyId, 'applications', {
      about: { applicationId: offer.applicationId },
    })
    return team.length ? new OfferAnswerNotification(team, job.title, offer) : null
  }

  prepare() {
    const data = {
      job: this.job,
      answer: this.#answer,
      what: ANSWERS[this.#answer],
      url: absoluteUrl(`/employer/offers/${this.offer.id}`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/offer_answer', data)
      .textView('emails/offer_answer_text', data)
  }
}
