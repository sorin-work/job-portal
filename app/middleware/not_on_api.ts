import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { isApiRequest } from '#services/public_api/errors'

type Middleware = { handle: (ctx: HttpContext, next: NextFn) => unknown }
type Load = () => Promise<{ default: new (...args: any[]) => Middleware }>

/**
 * Leaves out a middleware below /api. No session, no cookie and no CSRF
 * token there: a program with a token has no use for them, and a request that
 * a browser sends with its cookies has to get nowhere.
 */
export function notOnApi(load: Load) {
  return async () => ({
    default: class NotOnApi {
      async handle(ctx: HttpContext, next: NextFn) {
        if (isApiRequest(ctx)) return next()
        const { default: Original } = await load()
        const middleware = await ctx.containerResolver.make(Original)
        return middleware.handle(ctx, next)
      }
    },
  })
}
