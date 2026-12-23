import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type ApiToken from '#models/api_token'
import { bearerToken, tokenInQuery, type ApiScope, type TokenState } from '#domain/public_api'
import { ApiError, apiHeaders } from '#services/public_api/errors'
import { currentState, findToken, noteUse } from '#services/public_api/tokens'
import { countApiRequest } from '#start/limits/public_api'

const STOPPED: Record<Exclude<TokenState, 'active'>, () => ApiError> = {
  revoked: () => new ApiError('token_revoked', 'This token was revoked.'),
  expired: () => new ApiError('token_expired', 'This token has expired.'),
  maker_left: () =>
    new ApiError(
      'token_maker_left',
      'Whoever made this token is no owner of the company any more. Another owner has to make a new one.'
    ),
}

/**
 * The one way into the API: a token in the Authorization header. There is no
 * session here, so being signed in to the site does not help.
 */
export default class ApiTokenMiddleware {
  async handle(ctx: HttpContext, next: NextFn, options: { scope: ApiScope }) {
    apiHeaders(ctx)
    if (tokenInQuery(ctx.request.qs())) {
      throw new ApiError(
        'token_in_url',
        'Send the token in the Authorization header, not in the address. Addresses are written to logs, so revoke a token that was in one.'
      )
    }
    const given = bearerToken(ctx.request.header('authorization'))
    if (!given) {
      throw new ApiError('missing_token', 'Send a header "Authorization: Bearer" with a token.')
    }
    const token = await findToken(given)
    if (!token) throw new ApiError('invalid_token', 'There is no such token.')
    await countApiRequest(ctx, token.id)
    await assertUsable(token, options.scope)
    await noteUse(token)

    ctx.apiToken = token
    ctx.company = token.company
    return next()
  }
}

/** Needs the company loaded. */
export async function assertUsable(token: ApiToken, scope: ApiScope) {
  const state = await currentState(token)
  if (state !== 'active') throw STOPPED[state]()
  if (token.company.isSuspended) {
    throw new ApiError('company_suspended', 'The company is suspended.')
  }
  if (!token.scopes.includes(scope)) {
    throw new ApiError('insufficient_scope', `This token does not have the scope "${scope}".`)
  }
}

declare module '@adonisjs/core/http' {
  interface HttpContext {
    apiToken: ApiToken
  }
}
