import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

/** For the links in emails, which work without signing in. */
export const throttleMailLinks = limiter.define('mail_links', (ctx: HttpContext) => {
  return limiter.allowRequests(60).every('1 hour').usingKey(`mail_links:${ctx.request.ip()}`)
})
