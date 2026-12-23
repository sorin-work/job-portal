import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import { ROLE_LABELS } from '#domain/team_rights'
import { audit } from '#services/audit'
import { dropDraftsOfAbsent } from '#services/interview_form_service'
import { endBilling } from '#services/billing/billing_service'
import { forgetOwnConnection } from '#services/llm/company_connection'
import { releaseAbsentPeople } from '#services/talk_service'
import { TeamRefused, changeRole, findMember, removeMember } from '#services/team_service'
import { memberRoleValidator } from '#validators/team'

/** The people of the company: their roles, the adverts given to them, and leaving. */
export default class MembersController {
  /** The page to choose a role and the adverts that go with it. */
  async show({ inertia, params, company, membership }: HttpContext) {
    const member = await findMember(company.id, params.id)
    const given = await db
      .from('company_member_adverts')
      .where('member_id', member.id)
      .select('job_id')
    const jobs = await Job.query().where('company_id', company.id).orderBy('id', 'desc')
    return inertia.render('employer/member', {
      member: {
        id: member.id,
        role: member.role,
        fullName: member.user.fullName,
        email: member.user.email,
        isYou: member.id === membership.id,
      },
      given: given.map((row) => row.job_id as number),
      adverts: jobs.map(({ id, title, status }) => ({ id, title, status })),
    })
  }

  async destroy(ctx: HttpContext) {
    const { params, response, company, membership, session } = ctx
    const { id } = await findMember(company.id, params.id)
    if (id === membership.id) {
      session.flash('error', 'You cannot remove yourself.')
      return response.redirect().back()
    }
    const done = await this.#orRefuse(ctx, () => removeMember(company, id, { byThemselves: false }))
    if (!done) return response.redirect().back()

    const { member } = done
    await releaseAbsentPeople(company.id)
    await dropDraftsOfAbsent(company.id)
    await audit(ctx, 'member.remove', {
      companyId: company.id,
      subject: { type: 'user', id: member.userId },
      meta: { email: member.user.email },
    })
    session.flash('success', `${member.user.fullName} no longer has access to ${company.name}.`)
    return response.redirect().toPath('/employer/company')
  }

  /**
   * Owners give roles and can step down themselves. A company always keeps at
   * least one owner. It counts from the next click, also in pages that are open.
   */
  async updateRole(ctx: HttpContext) {
    const { params, request, response, company, auth, session } = ctx
    const { role, adverts } = await request.validateUsing(memberRoleValidator)
    const done = await this.#orRefuse(ctx, () =>
      changeRole(company, params.id, role, adverts ?? [])
    )
    if (!done) return response.redirect().back()

    const { member, from, given } = done
    await releaseAbsentPeople(company.id)
    await audit(ctx, 'member.role', {
      companyId: company.id,
      subject: { type: 'user', id: member.userId },
      meta: { email: member.user.email, from, role, adverts: given },
    })
    const label = ROLE_LABELS[role].toLowerCase()
    const article = /^[aeiou]/.test(label) ? 'an' : 'a'
    session.flash('success', `${member.user.fullName} is now ${article} ${label}.`)
    return response.redirect().toPath(
      // Whoever stepped down may not open the page any more.
      member.userId === auth.user!.id ? '/employer' : '/employer/company'
    )
  }

  /**
   * A member leaves on their own. The last owner cannot leave while others
   * are still in the company. An admin has nothing to leave: working for the
   * house company comes with being an admin.
   */
  async leave(ctx: HttpContext) {
    const { response, company, membership, auth, session } = ctx
    const { id } = membership
    if (id === null) {
      session.flash('error', `Admins work for ${company.name} as long as they are admins.`)
      return response.redirect().back()
    }
    const done = await this.#orRefuse(ctx, () => removeMember(company, id, { byThemselves: true }))
    if (!done) return response.redirect().back()

    if (done.nobodyLeft) {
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

  /** Null after telling why it cannot be done. */
  async #orRefuse<T>({ session }: HttpContext, work: () => Promise<T>): Promise<T | null> {
    try {
      return await work()
    } catch (error) {
      if (!(error instanceof TeamRefused)) throw error
      session.flash('error', error.message)
      return null
    }
  }
}
