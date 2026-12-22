import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type Company from '#models/company'
import { seatOf, type Seat } from '#services/company_people'

/**
 * Employer area. Resolves the signed-in user's company once, so every
 * controller below can scope its queries to `ctx.company`. Admins work here
 * for the house company, as owners; until it is set up they are sent to the
 * page that does it. Anyone else without a company gets a 403.
 */
export default class EmployerMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const user = ctx.auth.getUserOrFail()
    const seat = await seatOf(user)

    if (!seat && user.isAdmin && !wantsJson(ctx)) {
      return ctx.response.redirect().toPath('/admin/house')
    }
    if (!seat) return ctx.response.forbidden('This page is for employer accounts.')

    ctx.membership = seat.membership
    ctx.company = seat.company
    return next()
  }
}

/** A script that reads the answer has no use for a page to go to. */
function wantsJson({ request }: HttpContext) {
  return request.accepts(['html', 'json']) === 'json' && !request.header('x-inertia')
}

declare module '@adonisjs/core/http' {
  interface HttpContext {
    membership: Seat
    company: Company
  }
}
