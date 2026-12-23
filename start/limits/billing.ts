import limiter from '@adonisjs/limiter/services/main'

/** Every one of these is a question to the payment provider. */
export const throttleBilling = limiter.define('billing', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 hour')
    .usingKey(`billing:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage('That was a lot of tries. Please wait an hour.')
    })
})
