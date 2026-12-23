import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import CompanyMember from '#models/company_member'
import { releaseAbsentPeople } from '#services/talk_service'
import { dropDraftsOfAbsent } from '#services/interview_form_service'
import { endBilling } from '#services/billing/billing_service'
import { forgetOwnConnection } from '#services/llm/company_connection'
import vine from '@vinejs/vine'

const roleValidator = vine.compile(vine.object({ role: vine.enum(['owner', 'member'] as const) }))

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
    await releaseAbsentPeople(company.id)
    await dropDraftsOfAbsent(company.id)
    await audit(ctx, 'member.remove', {
      companyId: company.id,
      subject: { type: 'user', id: member.userId },
      meta: { email: member.user.email },
    })
    session.flash('success', `${member.user.fullName} no longer has access to ${company.name}.`)
    return response.redirect().back()
  }

  /**
   * Owners promote members or step down. A company always keeps at least
   * one owner.
   */
  async updateRole(ctx: HttpContext) {
    const { params, request, response, company, membership, session } = ctx
    if (!membership.isOwner) {
      return response.forbidden('Only owners can change roles.')
    }
    const { role } = await request.validateUsing(roleValidator)
    const member = await CompanyMember.query()
      .where('company_id', company.id)
      .where('id', Number(params.id) || 0)
      .preload('user')
      .firstOrFail()

    // The house company has its admins as owners, so any other may step down.
    if (member.role === 'owner' && role === 'member' && !company.isHouse) {
      const owners = await CompanyMember.query()
        .where('company_id', company.id)
        .where('role', 'owner')
        .count('* as total')
        .first()
      if (Number(owners?.$extras.total ?? 0) <= 1) {
        session.flash('error', 'A company needs at least one owner. Make someone else owner first.')
        return response.redirect().back()
      }
    }

    member.role = role
    await member.save()
    await audit(ctx, 'member.role', {
      companyId: company.id,
      subject: { type: 'user', id: member.userId },
      meta: { email: member.user.email, role },
    })
    session.flash(
      'success',
      `${member.user.fullName} is now ${role === 'owner' ? 'an owner' : 'a member'}.`
    )
    return response.redirect().back()
  }

  /**
   * A member leaves on their own. The last owner cannot leave while others
   * are still in the company. An admin has nothing to leave: working for the
   * house company comes with being an admin.
   */
  async leave(ctx: HttpContext) {
    const { response, company, membership, auth, session } = ctx
    if (membership.id === null) {
      session.flash('error', `Admins work for ${company.name} as long as they are admins.`)
      return response.redirect().back()
    }
    const others = await CompanyMember.query()
      .where('company_id', company.id)
      .whereNot('id', membership.id)
    const leavesNoOwner = membership.isOwner && !others.some((m) => m.isOwner)
    if (leavesNoOwner && others.length > 0 && !company.isHouse) {
      session.flash('error', 'You are the only owner. Make someone else owner before you leave.')
      return response.redirect().back()
    }
    await CompanyMember.query().where('id', membership.id).delete()
    if (others.length === 0) {
      await forgetOwnConnection(company.id)
      await endBilling(company.id)
    }
    await releaseAbsentPeople(company.id)
    await dropDraftsOfAbsent(company.id)
    await audit(ctx, 'member.leave', {
      companyId: company.id,
      subject: { type: 'user', id: auth.user!.id },
    })
    session.flash('success', `You left ${company.name}.`)
    return response.redirect('/')
  }
}
