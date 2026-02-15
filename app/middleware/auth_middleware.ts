import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { Authenticators } from '@adonisjs/auth/types'

/**
 * Auth middleware is used authenticate HTTP requests and deny
 * access to unauthenticated users.
 */
export default class AuthMiddleware {
  /**
   * The URL to redirect to, when authentication fails
   */
  redirectTo = '/login'

  async handle(
    ctx: HttpContext,
    next: NextFn,
    options: {
      guards?: (keyof Authenticators)[]
    } = {}
  ) {
    // Comes back to the page after signing in, for page loads only.
    const back = ctx.request.method() === 'GET' ? ctx.request.url(true) : null
    const loginRoute = back
      ? `${this.redirectTo}?next=${encodeURIComponent(back)}`
      : this.redirectTo
    await ctx.auth.authenticateUsing(options.guards, { loginRoute })
    return next()
  }
}
