import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import CompanyMember from '#models/company_member'
import type Company from '#models/company'

/**
 * Employer area. Resolves the signed-in user's company once, so every
 * controller below can scope its queries to `ctx.company`. Anyone without a
 * membership gets a 403.
 */
export default class EmployerMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const user = ctx.auth.getUserOrFail()
    const membership = user.isEmployer
      ? await CompanyMember.query().where('user_id', user.id).preload('company').first()
      : null

    if (!membership) {
      return ctx.response.forbidden('This page is for employer accounts.')
    }

    ctx.membership = membership
    ctx.company = membership.company
    return next()
  }
}

declare module '@adonisjs/core/http' {
  interface HttpContext {
    membership: CompanyMember
    company: Company
  }
}
