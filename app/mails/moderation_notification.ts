import { BaseMail } from '@adonisjs/mail'

export type ModerationEvent =
  | { kind: 'job_hidden'; job: string; reason: string }
  | { kind: 'job_restored'; job: string }
  | { kind: 'company_suspended'; reason: string }
  | { kind: 'company_restored' }

/**
 * Tells a company's owners what a moderator did and why. Sent to every
 * owner, since members may have left.
 */
export default class ModerationNotification extends BaseMail {
  subject: string

  constructor(
    private to: string[],
    private company: string,
    private event: ModerationEvent
  ) {
    super()
    this.subject = {
      job_hidden: `An advert of ${company} was hidden`,
      job_restored: `An advert of ${company} is visible again`,
      company_suspended: `${company} is suspended on job-portal`,
      company_restored: `${company} is no longer suspended`,
    }[event.kind]
  }

  prepare() {
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/moderation', { company: this.company, event: this.event })
      .textView('emails/moderation_text', { company: this.company, event: this.event })
  }
}
