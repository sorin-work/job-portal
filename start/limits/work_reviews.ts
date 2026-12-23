import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

const perAccount = (name: string, most: number) =>
  limiter.define(name, (ctx: HttpContext) =>
    limiter
      .allowRequests(most)
      .every('1 hour')
      .usingKey(`${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`)
      .limitExceeded((error) => {
        error.setMessage('That was a lot at once. Please wait an hour and try again.')
      })
  )

/** Each file can have a thousand pieces. How many a project takes a day is a limit of its own. */
export const throttleWorkFiles = perAccount('work_files', 60)

/** Reviews and answers by hand, one at a time. */
export const throttleWorkReviews = perAccount('work_reviews', 300)
