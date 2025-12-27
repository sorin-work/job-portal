import { BaseMail } from '@adonisjs/mail'
import type CompanyInvitation from '#models/company_invitation'
import type Company from '#models/company'
import type User from '#models/user'
import { absoluteUrl } from '#services/links'

export default class CompanyInvitationNotification extends BaseMail {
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

  prepare() {
    const url = absoluteUrl(`/invitations/${encodeURIComponent(this.token)}`)
    const data = { company: this.company, inviter: this.inviter, url }
    this.message
      .to(this.invitation.email)
      .htmlView('emails/company_invitation', data)
      .textView('emails/company_invitation_text', data)
  }
}
