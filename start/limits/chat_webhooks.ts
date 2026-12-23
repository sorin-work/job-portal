import limiter from '@adonisjs/limiter/services/main'

/** Every test is a message in somebody's channel. */
export const throttleChatTests = limiter.define('chat_tests', (ctx) => {
  return limiter
    .allowRequests(20)
    .every('1 hour')
    .usingKey(`chat_tests:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage('That was a lot of tests. Try again in an hour.')
    })
})
