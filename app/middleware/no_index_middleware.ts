import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Private areas ask search engines not to index them, in case a link to
 * one leaks. robots.txt alone only asks crawlers not to fetch.
 */
export default class NoIndexMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    ctx.response.header('x-robots-tag', 'noindex, nofollow')
    return next()
  }
}
