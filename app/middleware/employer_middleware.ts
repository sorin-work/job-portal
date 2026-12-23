import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import logger from '@adonisjs/core/services/logger'
import type Company from '#models/company'
import { rightForRoute } from '#domain/employer_routes'
import { seatOf, type Seat } from '#services/company_people'

/**
 * Employer area. Resolves the signed-in user's company once, so every
 * controller below can scope its queries to what `ctx.membership` reaches.
 * Admins work here for the house company, as owners; until it is set up they
 * are sent to the page that does it. Anyone else without a company gets a 403.
 *
 * Then it asks for the right the route needs, before anything is looked up. So
 * a refusal is the same for a record that exists and one that does not. The
 * role is read again at every request: a change counts from the next click.
 */
export default class EmployerMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const user = ctx.auth.getUserOrFail()
    const seat = await seatOf(user)

    if (!seat && user.isAdmin && !wantsJson(ctx)) {
      return ctx.response.redirect().toPath('/admin/house')
    }
    if (!seat) return ctx.response.forbidden('This page is for employer accounts.')

    const { pattern } = ctx.route!
    const right = rightForRoute(ctx.request.method(), pattern)
    if (!right) logger.error({ route: pattern }, 'this employer route has no right, so it is shut')
    if (!right || !seat.membership.may(right)) {
      const message = 'Your role in this company does not include this. An owner can change it.'
      return ctx.response.forbidden(wantsJson(ctx) ? { message } : message)
    }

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
