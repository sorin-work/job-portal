import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Around everything else for a shared profile, whose address is a secret:
 *
 * - no site that is linked there learns the address, and neither does a log of
 *   our own that writes down where requests for scripts came from
 * - no search engine keeps the page, and no cache
 * - a visitor gets no cookies. The session is read, to leave out the owner's
 *   own visits, and what it wants to write is dropped. A message that waits for
 *   its reader is still there on the next page.
 */
export default class SharedProfileMiddleware {
  async handle({ request, response }: HttpContext, next: NextFn) {
    if (!request.url().startsWith('/shared/')) return next()
    response.header('referrer-policy', 'no-referrer')
    response.header('x-robots-tag', 'noindex, nofollow, noarchive')
    response.header('cache-control', 'private, no-store')
    try {
      return await next()
    } finally {
      // Also when something went wrong and the error page follows.
      response.removeHeader('set-cookie')
    }
  }
}
