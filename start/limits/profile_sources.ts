import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const perAccount = (name: string, ctx: HttpContext) =>
  `${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`

/** Each may cost a hundred requests to GitHub, which itself allows ten an hour. */
export const throttleGithub = limiter.define('github_import', (ctx) => {
  return limiter
    .allowRequests(10)
    .every('1 hour')
    .usingKey(perAccount('github_import', ctx))
    .limitExceeded((error) => {
      error.setMessage('You connected GitHub ten times in an hour. Try again later.')
    })
})

export const throttleLinkedIn = limiter.define('linkedin_import', (ctx) => {
  return limiter
    .allowRequests(20)
    .every('1 hour')
    .usingKey(perAccount('linkedin_import', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of files. Try again in an hour.')
    })
})
