import CompanyInvitation from '#models/company_invitation'
import type Company from '#models/company'
import User from '#models/user'
import { ROLE_LABELS } from '#domain/team_rights'
import { absoluteUrl } from '#services/links'
import { QueuedMail, seal, unseal } from '#services/mail_queue'

export default class CompanyInvitationNotification extends QueuedMail {
  readonly queueName = 'company_invitation'
  subject: string

  constructor(
    private invitation: CompanyInvitation,
    private company: Company,
    private inviter: User,
    private token: string
  ) {
    super()
    this.subject = `Join ${company.name} on job-portal`
  }

  toQueue() {
    return { inviterId: this.inviter.id, token: seal(this.token) }
  }

  static async fromQueue(data: { inviterId: number; token: string }) {
    const token = unseal(data.token)
    // Withdrawn, accepted, or sent again with a new link.
    const invitation = token ? await CompanyInvitation.findOpen(token) : null
    const inviter = await User.find(data.inviterId)
    if (!token || !invitation || !inviter) return null
    return new CompanyInvitationNotification(invitation, invitation.company, inviter, token)
  }

  prepare() {
    const url = absoluteUrl(`/invitations/${encodeURIComponent(this.token)}`)
    const role = ROLE_LABELS[this.invitation.role]
    const data = { company: this.company, inviter: this.inviter, role, url }
    this.message
      .to(this.invitation.email)
      .htmlView('emails/company_invitation', data)
      .textView('emails/company_invitation_text', data)
  }
}
