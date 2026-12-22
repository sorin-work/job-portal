import limiter from '@adonisjs/limiter/services/main'

/**
 * "Say hello" sends a request to an address that the company typed in, so it
 * is not for trying out many.
 */
export const throttleOwnModelTest = limiter.define('own_model_test', (ctx) => {
  return limiter
    .allowRequests(20)
    .every('1 hour')
    .usingKey(`own_model_test:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage('That was a lot of tests. Try again in an hour.')
    })
})
