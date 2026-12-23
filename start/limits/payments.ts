import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const perAccount = (name: string, ctx: HttpContext) =>
  `${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`

/** Every one of these is an email to somebody. */
export const throttleInvoices = limiter.define('invoices', (ctx) => {
  return limiter
    .allowRequests(60)
    .every('1 hour')
    .usingKey(perAccount('invoices', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of invoices. Please wait an hour.')
    })
})

/** Every one of these is a question to the payment provider. */
export const throttleProvider = limiter.define('payment_provider', (ctx) => {
  return limiter
    .allowRequests(60)
    .every('1 hour')
    .usingKey(perAccount('payment_provider', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of tries. Please wait an hour.')
    })
})
