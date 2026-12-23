import type { HttpContext } from '@adonisjs/core/http'
import hash from '@adonisjs/core/services/hash'
import { changePasswordValidator, deleteAccountValidator } from '#validators/auth'
import { DeletionRefused, deleteAccount } from '#services/account_deletion'
import { audit } from '#services/audit'
import env from '#start/env'
import CompanyMember from '#models/company_member'

export default class AccountController {
  async show({ inertia, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    return inertia.render('account/settings', {
      account: {
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        createdAt: user.createdAt.toISO(),
      },
      // The address every email comes from. docs/data-export.md asks that somebody reads it.
      contact: env.get('MAIL_FROM', 'jobs@example.com'),
    })
  }

  async changePassword({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(changePasswordValidator)
    if (!(await hash.verify(user.password, data.currentPassword))) {
      session.flashErrors({ currentPassword: 'That is not your current password.' })
      return response.redirect().back()
    }
    user.password = data.password
    await user.save()
    // A new session id, so a copied session cookie from before the change
    // stops working. Cookie sessions cannot end other devices' sessions;
    // that is on the roadmap.
    await auth.use('web').login(user)
    session.flash('success', 'Password changed.')
    return response.redirect().back()
  }

  async destroy(ctx: HttpContext) {
    const { request, response, auth, session } = ctx
    const user = auth.getUserOrFail()
    const { password } = await request.validateUsing(deleteAccountValidator)
    if (!(await hash.verify(user.password, password))) {
      session.flashErrors({ deletePassword: 'That is not your password.' })
      return response.redirect().back()
    }

    const membership = user.isEmployer ? await CompanyMember.findBy('user_id', user.id) : null
    try {
      await deleteAccount(user)
    } catch (error) {
      if (error instanceof DeletionRefused) {
        session.flash('error', error.message)
        return response.redirect().back()
      }
      throw error
    }

    if (membership) {
      await audit(ctx, 'member.delete_account', {
        companyId: membership.companyId,
        formerActor: { email: user.email, role: user.role },
      })
    }
    await auth.use('web').logout()
    session.flash('success', 'Your account is deleted.')
    return response.redirect('/')
  }
}
