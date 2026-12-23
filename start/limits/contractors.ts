import limiter from '@adonisjs/limiter/services/main'

/** Somebody who saves after every line of a few weeks. */
export const throttleHours = limiter.define('hours', (ctx) => {
  return limiter
    .allowRequests(120)
    .every('10 minutes')
    .usingKey(`hours:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('That was a lot of changes. Wait a few minutes and try again.')
    })
})

/** Each of these sends the contractor an email. */
export const throttleEngagements = limiter.define('engagements', (ctx) => {
  return limiter
    .allowRequests(60)
    .every('1 hour')
    .usingKey(`engagements:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('That was a lot of changes. Wait an hour and try again.')
    })
})
