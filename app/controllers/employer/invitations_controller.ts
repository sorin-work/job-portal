import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import CompanyInvitation from '#models/company_invitation'
import CompanyMember from '#models/company_member'
import User from '#models/user'
import CompanyInvitationNotification from '#mails/company_invitation_notification'
import { invitationValidator } from '#validators/company'

export default class InvitationsController {
  async store(ctx: HttpContext) {
    const { request, response, company, membership, auth, session } = ctx
    if (!membership.isOwner) {
      return response.forbidden('Only owners can invite people.')
    }
    const data = await request.validateUsing(invitationValidator)

    const existing = await User.findBy('email', data.email)
    if (existing?.isAdmin && company.isHouse) {
      session.flashErrors({ email: 'This person is an admin and works here already.' })
      return response.redirect().back()
    }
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
    await audit(ctx, 'member.invite', {
      companyId: company.id,
      subject: { type: 'invitation', id: invitation.id },
      meta: { email: data.email, role: data.role },
    })
    session.flash('success', `Invitation sent to ${data.email}.`)
    return response.redirect().back()
  }

  async destroy(ctx: HttpContext) {
    const { params, response, company, membership, session } = ctx
    if (!membership.isOwner) {
      return response.forbidden('Only owners can withdraw invitations.')
    }
    const invitation = await CompanyInvitation.query()
      .where('company_id', company.id)
      .where('id', params.id)
      .firstOrFail()
    await invitation.delete()
    await audit(ctx, 'member.invite_withdraw', {
      companyId: company.id,
      subject: { type: 'invitation', id: invitation.id },
      meta: { email: invitation.email },
    })
    session.flash('success', `The invitation for ${invitation.email} is withdrawn.`)
    return response.redirect().back()
  }

  /**
   * A fresh link and seven more days. The old link stops working.
   */
  async resend(ctx: HttpContext) {
    const { params, response, company, membership, auth, session } = ctx
    if (!membership.isOwner) {
      return response.forbidden('Only owners can resend invitations.')
    }
    const invitation = await CompanyInvitation.query()
      .where('company_id', company.id)
      .where('id', Number(params.id) || 0)
      .whereNull('accepted_at')
      .firstOrFail()
    const { token, tokenHash } = CompanyInvitation.newToken()
    invitation.merge({ tokenHash, expiresAt: DateTime.now().plus({ days: 7 }) })
    await invitation.save()
    await mail.sendLater(new CompanyInvitationNotification(invitation, company, auth.user!, token))
    await audit(ctx, 'member.invite', {
      companyId: company.id,
      subject: { type: 'invitation', id: invitation.id },
      meta: { email: invitation.email, resent: true },
    })
    session.flash('success', `Invitation sent again to ${invitation.email}.`)
    return response.redirect().back()
  }
}
