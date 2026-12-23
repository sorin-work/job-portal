import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const perAccount = (name: string, ctx: HttpContext) =>
  `${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`

/** Every sent and every withdrawn offer is an email to somebody. */
export const throttleOffers = limiter.define('offers', (ctx) => {
  return limiter
    .allowRequests(40)
    .every('1 hour')
    .usingKey(perAccount('offers', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of offers. Wait an hour and go on then.')
    })
})

/** Asks an outside provider, when there is one. */
export const throttleSigning = limiter.define('signing', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 hour')
    .usingKey(perAccount('signing', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of tries. Wait an hour and try again.')
    })
})
