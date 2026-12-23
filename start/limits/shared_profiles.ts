import type { HttpContext } from '@adonisjs/core/http'
import { errors } from '@adonisjs/limiter'
import limiter from '@adonisjs/limiter/services/main'

/**
 * Making, changing and ending links to one's profile. Each new one is an
 * address of this site that somebody can send to strangers.
 */
export const throttleShares = limiter.define('profile_shares', (ctx: HttpContext) => {
  return limiter
    .allowRequests(60)
    .every('1 hour')
    .usingKey(`profile_shares:${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('Those were a lot of changes to your links. Try again in an hour.')
    })
})

/**
 * Against guessing addresses: thirty that lead nowhere in ten minutes, then
 * nothing opens for a while. Only those are counted, so the address of
 * somebody who looks at a page that exists is not written down anywhere, not
 * even here.
 */
const guesses = () => limiter.use({ requests: 30, duration: '10 minutes' })
const keyOf = ({ request }: HttpContext) => `shared_guess:${request.ip()}`

export async function refuseGuessing(ctx: HttpContext) {
  const counted = await guesses().get(keyOf(ctx))
  if (counted && counted.remaining <= 0) throw new errors.E_TOO_MANY_REQUESTS(counted)
}

export async function countGuess(ctx: HttpContext) {
  await guesses().increment(keyOf(ctx))
}
