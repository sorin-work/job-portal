import limiter from '@adonisjs/limiter/services/main'

/**
 * The page saves two seconds after the last key, and every ten seconds at the
 * latest. That is far below this, also with two conversations at once.
 */
export const throttleFormSaves = limiter.define('interview-form-saves', (ctx) => {
  return limiter
    .allowRequests(600)
    .every('10 minutes')
    .usingKey(`interview-form-saves:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('That was very quick. Your text is kept here and saved in a while.')
    })
})
