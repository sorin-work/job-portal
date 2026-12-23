import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

/**
 * The limit per month is in the database. These are for what it does not
 * count: starts and answers at which a model failed.
 */
export const throttlePracticeStart = limiter.define('practice_start', (ctx: HttpContext) =>
  limiter
    .allowRequests(10)
    .every('1 day')
    .usingKey(`practice_start:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('You have started this many times today. Try again tomorrow.')
    })
)

export const throttlePracticeAnswer = limiter.define('practice_answer', (ctx: HttpContext) =>
  limiter
    .allowRequests(30)
    .every('1 hour')
    .usingKey(`practice_answer:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('That was a lot of answers. Wait a while and send it again.')
    })
)
