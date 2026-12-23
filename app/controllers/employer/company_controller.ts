import type { HttpContext } from '@adonisjs/core/http'
import { ROLE_LABELS } from '#domain/team_rights'
import { audit } from '#services/audit'
import CompanyMember from '#models/company_member'
import CompanyInvitation from '#models/company_invitation'
import { companyValidator } from '#validators/company'
import { DateTime } from 'luxon'
import { billing } from '#services/billing/registry'

export default class CompanyController {
  async show({ inertia, company, membership }: HttpContext) {
    const seesTeam = membership.may('team.view')
    const members = await CompanyMember.query()
      .where('company_id', company.id)
      // Whoever does not see the team still sees themselves, to be able to leave.
      .if(!seesTeam, (q) => q.where('id', membership.id ?? 0))
      .preload('user')
      .orderBy('created_at', 'asc')
    const invitations = seesTeam
      ? await CompanyInvitation.query()
          .where('company_id', company.id)
          .whereNull('accepted_at')
          .where('expires_at', '>', DateTime.now().toSQL()!)
          .orderBy('created_at', 'desc')
      : []

    return inertia.render('employer/company', {
      company: {
        id: company.id,
        name: company.name,
        slug: company.slug,
        website: company.website,
        location: company.location,
        about: company.about,
        isHouse: company.isHouse,
      },
      hasPlans: billing() !== null && !company.isHouse,
      canManage: membership.may('team.manage'),
      members: members.map((m) => ({
        id: m.id,
        role: ROLE_LABELS[m.role],
        fullName: m.user.fullName,
        email: m.user.email,
        isYou: m.id === membership.id,
      })),
      invitations: invitations.map((i) => ({
        id: i.id,
        email: i.email,
        role: ROLE_LABELS[i.role],
        expiresAt: i.expiresAt.toISO(),
      })),
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, company, session } = ctx
    const data = await request.validateUsing(companyValidator)
    company.merge({
      name: data.name,
      website: data.website ?? null,
      location: data.location ?? null,
      about: data.about ?? null,
    })
    await company.save()
    await audit(ctx, 'company.update', { companyId: company.id, meta: { name: company.name } })
    session.flash('success', 'Company profile saved.')
    return response.redirect().back()
  }
}
