import ContactRequest from '#models/contact_request'
import { isInvitation, type RequestKind } from '#domain/contact_requests'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { mailAddressesOf } from '#services/company_people'

/**
 * Tells the team that somebody said yes. As with applications, who it is
 * stays behind the sign-in.
 */
export default class ContactAcceptedNotification extends QueuedMail {
  readonly queueName = 'contact_accepted'
  subject: string

  constructor(
    private to: string[],
    private job: string,
    private requestId: number,
    private kind: RequestKind = 'talk'
  ) {
    super()
    this.subject = isInvitation(kind)
      ? `Someone said yes to your invitation for ${job}`
      : `Someone would like to talk about ${job}`
  }

  toQueue() {
    return { requestId: this.requestId }
  }

  static async fromQueue({ requestId }: { requestId: number }) {
    const request = await ContactRequest.query().where('id', requestId).preload('job').first()
    const team = request
      ? await mailAddressesOf(request.companyId, 'contacts', { about: { jobId: request.jobId } })
      : []
    if (!request || !team.length) return null
    return new ContactAcceptedNotification(team, request.job.title, requestId, request.kind)
  }

  prepare() {
    const data = {
      job: this.job,
      invitation: isInvitation(this.kind),
      url: absoluteUrl('/employer/contact-requests'),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/contact_accepted', data)
      .textView('emails/contact_accepted_text', data)
  }
}
