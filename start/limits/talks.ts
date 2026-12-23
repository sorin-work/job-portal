import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

/** Every change sends emails to several people. */
const changes = (name: string, most: number) =>
  limiter.define(name, (ctx: HttpContext) => {
    return limiter
      .allowRequests(most)
      .every('1 hour')
      .usingKey(`${name}:${ctx.auth.user?.id ?? ctx.request.ip()}`)
      .limitExceeded((error) => {
        error.setMessage('That was a lot of changes. Please wait an hour and try again.')
      })
  })

/** The applicant picks, moves and cancels. */
export const throttleTalkChoices = changes('talk_choices', 30)

/** Somebody on a team may set up talks with many applicants in a row. */
export const throttleTalkOffers = changes('talk_offers', 120)
