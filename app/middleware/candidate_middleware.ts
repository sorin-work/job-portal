import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Pages for people looking for work. Employers and admins get a 403.
 */
export default class CandidateMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    if (!ctx.auth.getUserOrFail().isCandidate) {
      return ctx.response.forbidden('This page is for candidate accounts.')
    }
    return next()
  }
}
