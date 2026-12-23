import limiter from '@adonisjs/limiter/services/main'

/** Going through a pile by hand stays far below this. */
export const throttleLabels = limiter.define('labels', (ctx) => {
  return limiter
    .allowRequests(300)
    .every('10 minutes')
    .usingKey(`labels:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('That was a lot of labels in a short time. Go on in ten minutes.')
    })
})
