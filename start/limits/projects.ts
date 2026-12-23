import limiter from '@adonisjs/limiter/services/main'

/**
 * Each step can email up to 200 people. Thirty an hour are plenty for a team
 * that picks them by hand.
 */
export const throttleOffers = limiter.define('project_offers', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 hour')
    .usingKey(`project_offers:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage('Your company has offered places many times in the last hour. Wait a bit.')
    })
})
