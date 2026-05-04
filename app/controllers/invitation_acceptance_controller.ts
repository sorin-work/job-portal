import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import CompanyInvitation from '#models/company_invitation'
import CompanyMember from '#models/company_member'
import User from '#models/user'
import { acceptInvitationValidator } from '#validators/company'

/**
 * The link in an invitation email. A new address gets a short sign-up form;
 * an existing employer account without a company joins with one click. The
 * link itself proves the address, so the new account starts verified.
 */
export default class InvitationAcceptanceController {
  async show({ params, inertia, auth, response, session }: HttpContext) {
    const invitation = await CompanyInvitation.findOpen(params.token)
    if (!invitation) {
      session.flash('error', 'This invitation has expired, was withdrawn or was used already.')
      return response.redirect('/')
    }

    const account = await User.findBy('email', invitation.email)
    const user = auth.user
    let problem: string | null = null
    if (user && user.email !== invitation.email) {
      problem = `The invitation is for ${invitation.email}, but you are signed in as ${user.email}.`
    } else if (account && !account.isEmployer) {
      problem = `${invitation.email} is a candidate account. Ask for an invitation to another address.`
    } else if (account && (await CompanyMember.findBy('user_id', account.id))) {
      problem = `${invitation.email} already belongs to a company.`
    }

    return inertia.render('invitations/accept', {
      token: params.token,
      company: { name: invitation.company.name },
      email: invitation.email,
      hasAccount: !!account,
      signedIn: !!user && user.email === invitation.email,
      problem,
    })
  }

  async store(ctx: HttpContext) {
    const { params, request, auth, response, session } = ctx
    const invitation = await CompanyInvitation.findOpen(params.token)
    if (!invitation) {
      session.flash('error', 'This invitation has expired, was withdrawn or was used already.')
      return response.redirect('/')
    }

    let user = await User.findBy('email', invitation.email)
    if (user) {
      // Existing accounts must be signed in as the invited address.
      if (!auth.user || auth.user.id !== user.id || !user.isEmployer) {
        return response.redirect(`/invitations/${encodeURIComponent(params.token)}`)
      }
      if (await CompanyMember.findBy('user_id', user.id)) {
        return response.redirect(`/invitations/${encodeURIComponent(params.token)}`)
      }
    }

    const data = user ? null : await request.validateUsing(acceptInvitationValidator)

    user = await db.transaction(async (trx) => {
      let member = user
      if (!member) {
        member = await User.create(
          {
            email: invitation.email,
            fullName: data!.fullName,
            password: data!.password,
            role: 'employer',
            emailVerifiedAt: DateTime.now(),
          },
          { client: trx }
        )
      }
      await CompanyMember.create(
        { companyId: invitation.companyId, userId: member.id, role: invitation.role },
        { client: trx }
      )
      invitation.useTransaction(trx)
      invitation.acceptedAt = DateTime.now()
      await invitation.save()
      return member
    })

    await auth.use('web').login(user)
    await audit(ctx, 'member.join', {
      companyId: invitation.companyId,
      subject: { type: 'user', id: user.id },
      meta: { role: invitation.role },
    })
    session.flash('success', `Welcome to ${invitation.company.name}.`)
    return response.redirect('/employer')
  }
}
