import type { HttpContext } from '@adonisjs/core/http'
import CompanyMember from '#models/company_member'

export default class MembersController {
  async destroy({ params, response, company, membership, session }: HttpContext) {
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
    session.flash('success', `${member.user.fullName} no longer has access to ${company.name}.`)
    return response.redirect().back()
  }
}
