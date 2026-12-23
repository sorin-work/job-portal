import limiter from '@adonisjs/limiter/services/main'

/** Each file reads everything of the company again. */
export const throttleAuditorFile = limiter.define('auditor_file', (ctx) => {
  return limiter
    .allowRequests(10)
    .every('1 hour')
    .usingKey(`auditor_file:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage('Your company has made this file ten times in an hour. Try again later.')
    })
})
