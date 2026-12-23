import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const perAccount = (name: string, ctx: HttpContext) =>
  `${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`

/** Twelve documents, each handed in a few times. */
export const throttleDocuments = limiter.define('project_documents', (ctx) => {
  return limiter
    .allowRequests(40)
    .every('1 hour')
    .usingKey(perAccount('project_documents', ctx))
    .limitExceeded((error) => {
      error.setMessage('That was a lot of files. Wait an hour and go on then.')
    })
})

/** Changes of the list, which can mean an email to everybody in the project. */
export const throttleSteps = limiter.define('project_steps', (ctx) => {
  return limiter
    .allowRequests(60)
    .every('1 hour')
    .usingKey(`project_steps:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage('Your company has changed lists many times in the last hour. Wait a bit.')
    })
})
