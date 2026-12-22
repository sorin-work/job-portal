import limiter from '@adonisjs/limiter/services/main'

/**
 * Everybody shares one runner that does one thing at a time. Six runs a
 * minute are plenty for somebody who reads the results. Trial runs of an
 * employer count here as well.
 */
export const throttleCodeRuns = limiter.define('code-runs', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('5 minutes')
    .usingKey(`code-runs:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('Those were a lot of runs. Wait a few minutes; you can go on writing.')
    })
})

/** The page saves the code by itself every twenty seconds while it changes. */
export const throttleCodeSaves = limiter.define('code-saves', (ctx) => {
  return limiter
    .allowRequests(120)
    .every('10 minutes')
    .usingKey(`code-saves:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('That was very quick. Wait a moment and try again.')
    })
})
