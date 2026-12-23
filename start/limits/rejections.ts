import limiter from '@adonisjs/limiter/services/main'

/** Drafts cost money. Rejecting itself has no limit, as before. */
export const throttleRejectionDrafts = limiter.define('rejection_drafts', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 hour')
    .usingKey(`rejection_drafts:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage(
        'Your company has asked for a lot of drafts. Try again in an hour, or write it yourself.'
      )
    })
})
