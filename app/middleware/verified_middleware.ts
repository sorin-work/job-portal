import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Applying and publishing need a confirmed email address. Runs after the
 * auth middleware.
 */
export default class VerifiedMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const user = ctx.auth.getUserOrFail()
    if (!user.isVerified) {
      if (ctx.request.accepts(['html', 'json']) === 'json' && !ctx.request.header('x-inertia')) {
        return ctx.response.forbidden({ message: 'Confirm your email address first' })
      }
      return ctx.response.redirect('/verify-email')
    }
    return next()
  }
}
