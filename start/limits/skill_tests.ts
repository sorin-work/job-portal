import limiter from '@adonisjs/limiter/services/main'

/** Each start draws questions; nobody has thirty tests to begin in a day. */
export const throttleSkillTestStart = limiter.define('skill_test_start', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 day')
    .usingKey(`skill_test_start:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('You have started a lot of tests today. Go on tomorrow.')
    })
})

/**
 * Every tick is saved, and a page without a connection tries again every few
 * seconds. Generous, because a refused save could cost an answer.
 */
export const throttleSkillTestAnswers = limiter.define('skill_test_answers', (ctx) => {
  return limiter
    .allowRequests(600)
    .every('10 minutes')
    .usingKey(`skill_test_answers:${ctx.auth.user?.id ?? ctx.request.ip()}`)
})
