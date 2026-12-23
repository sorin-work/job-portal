import Company from '#models/company'
import { QueuedMail } from '#services/mail_queue'
import { mailAddressesOf } from '#services/company_people'

export type ModerationEvent =
  | { kind: 'job_hidden'; job: string; reason: string }
  | { kind: 'job_restored'; job: string }
  | { kind: 'company_suspended'; reason: string }
  | { kind: 'company_restored' }

/**
 * Tells a company's owners what a moderator did and why. Sent to every
 * owner, since members may have left.
 */
export default class ModerationNotification extends QueuedMail {
  readonly queueName = 'moderation'
  subject: string

  constructor(
    private to: string[],
    private company: Company,
    private event: ModerationEvent
  ) {
    super()
    this.subject = {
      job_hidden: `An advert of ${company.name} was hidden`,
      job_restored: `An advert of ${company.name} is visible again`,
      company_suspended: `${company.name} is suspended on job-portal`,
      company_restored: `${company.name} is no longer suspended`,
    }[event.kind]
  }

  toQueue() {
    // The words of that moment: the record may say something else by then.
    return { companyId: this.company.id, event: this.event }
  }

  static async fromQueue(data: { companyId: number; event: ModerationEvent }) {
    const company = await Company.find(data.companyId)
    const owners = company
      ? await mailAddressesOf(company.id, 'adverts', 'company', { needs: 'company.update' })
      : []
    if (!company || !owners.length) return null
    return new ModerationNotification(owners, company, data.event)
  }

  prepare() {
    const data = { company: this.company.name, event: this.event }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/moderation', data)
      .textView('emails/moderation_text', data)
  }
}
