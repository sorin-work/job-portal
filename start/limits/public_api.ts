import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'
import { errors } from '@adonisjs/limiter'
import { API_REQUESTS_PER_MINUTE } from '#domain/public_api'
import { ApiError } from '#services/public_api/errors'

/**
 * Per token, so that one program that runs wild does not stop the others of
 * the same company. Every answer says how much is left.
 */
export async function countApiRequest({ response }: HttpContext, tokenId: number) {
  const perToken = limiter.use({ requests: API_REQUESTS_PER_MINUTE, duration: '1 minute' })
  const headers = (remaining: number, seconds: number) => {
    response.header('x-ratelimit-limit', String(API_REQUESTS_PER_MINUTE))
    response.header('x-ratelimit-remaining', String(Math.max(0, remaining)))
    response.header('x-ratelimit-reset', String(seconds))
  }
  try {
    const { remaining, availableIn } = await perToken.consume(`api:${tokenId}`)
    headers(remaining, availableIn)
  } catch (error) {
    if (!(error instanceof errors.E_TOO_MANY_REQUESTS)) throw error
    const { availableIn } = error.response
    headers(0, availableIn)
    response.header('retry-after', String(availableIn))
    throw new ApiError(
      'rate_limited',
      `More than ${API_REQUESTS_PER_MINUTE} requests in a minute. Wait ${availableIn} seconds.`
    )
  }
}

/** Tests and repeats send a request to an address that the company typed in. */
export const throttleWebhookSends = limiter.define('webhook_sends', (ctx) => {
  return limiter
    .allowRequests(60)
    .every('1 hour')
    .usingKey(`webhook_sends:${ctx.company.id}`)
    .limitExceeded((error) => {
      error.setMessage('Those were a lot of deliveries by hand. Try again in an hour.')
    })
})
