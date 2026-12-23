import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Talk from '#models/talk'
import { isActive } from '#domain/pipeline'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { talkQuery } from '#services/talk_facts'

/**
 * No time on offer suits the applicant. What they wrote is on the page and
 * not in here.
 */
export default class TalkTimesWantedNotification extends QueuedMail {
  readonly queueName = 'talk_times_wanted'
  subject: string

  constructor(
    private to: string[],
    private talk: Talk
  ) {
    super()
    this.subject = `Other times wanted for the talk about ${talk.application.job.title}`
  }

  /** Those who take part; if none is left, whoever reads about interviews. */
  static async receivers(talk: Talk, trx?: TransactionClientContract) {
    if (talk.people.length) return talk.people.map((person) => person.email)
    const about = { applicationId: talk.applicationId }
    return mailAddressesOf(talk.application.job.companyId, 'interviews', about, { trx })
  }

  toQueue() {
    return { talkId: this.talk.id }
  }

  static async fromQueue({ talkId }: { talkId: number }) {
    const talk = await talkQuery().where('id', talkId).first()
    // New times are on offer already, or there is nothing to talk about.
    if (!talk || talk.status !== 'open' || !talk.askedAt) return null
    if (!isActive(talk.application.status)) return null
    const to = await this.receivers(talk)
    return to.length ? new TalkTimesWantedNotification(to, talk) : null
  }

  prepare() {
    const { application } = this.talk
    const data = {
      name: application.job.company.name,
      lines: [
        `None of the times for a talk about ${application.job.title} suits ${application.candidateName}. If they wrote when it would suit them, you can read it on the page.`,
      ],
      facts: [],
      after: [],
      action: {
        label: 'Offer other times',
        url: absoluteUrl(`/employer/applications/${application.id}/talk`),
      },
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/talk', data)
      .textView('emails/talk_text', data)
  }
}
