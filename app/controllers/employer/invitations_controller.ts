import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import CompanyInvitation from '#models/company_invitation'
import CompanyMember from '#models/company_member'
import User from '#models/user'
import CompanyInvitationNotification from '#mails/company_invitation_notification'
import { invitationValidator } from '#validators/company'

export default class InvitationsController {
  async store({ request, response, company, membership, auth, session }: HttpContext) {
    if (!membership.isOwner) {
      return response.forbidden('Only owners can invite people.')
    }
    const data = await request.validateUsing(invitationValidator)

    const existing = await User.findBy('email', data.email)
    if (existing) {
      const member = await CompanyMember.findBy('user_id', existing.id)
      if (member) {
        session.flashErrors({
          email:
            member.companyId === company.id
              ? 'This person is already on the team.'
              : 'This address belongs to a member of another company.',
        })
        return response.redirect().back()
      }
    }

    // A new invitation replaces an open one for the same address.
    await CompanyInvitation.query()
      .where('company_id', company.id)
      .where('email', data.email)
      .whereNull('accepted_at')
      .delete()

    const { token, tokenHash } = CompanyInvitation.newToken()
    const invitation = await CompanyInvitation.create({
      companyId: company.id,
      email: data.email,
      role: data.role,
      tokenHash,
      invitedById: auth.user!.id,
      expiresAt: DateTime.now().plus({ days: 7 }),
    })

    await mail.sendLater(new CompanyInvitationNotification(invitation, company, auth.user!, token))
    session.flash('success', `Invitation sent to ${data.email}.`)
    return response.redirect().back()
  }

  async destroy({ params, response, company, membership, session }: HttpContext) {
    if (!membership.isOwner) {
      return response.forbidden('Only owners can withdraw invitations.')
    }
    const invitation = await CompanyInvitation.query()
      .where('company_id', company.id)
      .where('id', params.id)
      .firstOrFail()
    await invitation.delete()
    session.flash('success', `The invitation for ${invitation.email} is withdrawn.`)
    return response.redirect().back()
  }
}
