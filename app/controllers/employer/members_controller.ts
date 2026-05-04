import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import CompanyMember from '#models/company_member'

export default class MembersController {
  async destroy(ctx: HttpContext) {
    const { params, response, company, membership, session } = ctx
    if (!membership.isOwner) {
      return response.forbidden('Only owners can remove people.')
    }
    const member = await CompanyMember.query()
      .where('company_id', company.id)
      .where('id', params.id)
      .preload('user')
      .firstOrFail()

    if (member.id === membership.id) {
      session.flash('error', 'You cannot remove yourself.')
      return response.redirect().back()
    }

    await member.delete()
    await audit(ctx, 'member.remove', {
      companyId: company.id,
      subject: { type: 'user', id: member.userId },
      meta: { email: member.user.email },
    })
    session.flash('success', `${member.user.fullName} no longer has access to ${company.name}.`)
    return response.redirect().back()
  }
}
