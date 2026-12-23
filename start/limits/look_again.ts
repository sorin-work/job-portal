import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'

/**
 * Both send emails. One request per interview is all there is, so this only
 * stops somebody who tries; the team may show many scorecards in a row.
 */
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

export const throttleLookAgain = perAccount('look_again', 20)
export const throttleLookAgainTeam = perAccount('look_again_team', 120)
