import type { HttpContext } from '@adonisjs/core/http'
import { errors as httpErrors } from '@adonisjs/core'

/**
 * Who may show a page of ours in a frame: nobody. Shield says so on every
 * route (config/shield.ts). This says it where shield does not run, on error
 * pages for addresses without a route and below /embed.
 *
 * `allowFraming` is for one page only, the list of open adverts for a
 * company's own site. tests/functional/embedded_jobs.spec.ts goes through all
 * routes and fails when a second one uses it.
 */

const POLICY = 'content-security-policy'

export function refuseFraming({ response }: Pick<HttpContext, 'response'>) {
  response.header('x-frame-options', 'DENY')
  // Where shield ran, its policy says this and more, so it stays.
  response.safeHeader(POLICY, `frame-ancestors 'none'`)
}

/**
 * X-Frame-Options has no word for "everybody", so it has to go. `policy` is
 * the rest of the security policy.
 */
export function allowFraming({ response }: Pick<HttpContext, 'response'>, policy: string[]) {
  response.removeHeader('x-frame-options')
  response.header(POLICY, [...policy, 'frame-ancestors *'].join('; '))
}

/* ------------------------------------------------------------ below /embed */

/**
 * Everything below /embed is for other people's sites. As below /api there is
 * no session, no cookie and nobody signed in, see not_on_api.ts.
 */
export function isEmbedRequest({ request }: Pick<HttpContext, 'request'>) {
  return request.url().startsWith('/embed/')
}

/** On every answer below /embed. The framed page allows framing after it. */
export function embedHeaders(ctx: Pick<HttpContext, 'response'>) {
  refuseFraming(ctx)
  const { response } = ctx
  response.header('x-robots-tag', 'noindex')
  // From shield on other routes.
  response.header('x-content-type-options', 'nosniff')
  response.header('strict-transport-security', 'max-age=15552000')
  // A public list, asked for without cookies: any site may read it, and why
  // there is none. Without "allow-credentials", so it never says who asks.
  response.header('access-control-allow-origin', '*')
}

/** Plain words: the error pages of the app need a session. */
export function answerEmbedError(error: unknown, ctx: HttpContext) {
  const missing = error instanceof httpErrors.E_ROUTE_NOT_FOUND
  embedHeaders(ctx)
  ctx.response.header('cache-control', 'no-store')
  ctx.response.header('content-type', 'text/plain; charset=utf-8')
  return ctx.response
    .status(missing ? 404 : 500)
    .send(missing ? 'There is nothing at this address.' : 'Something went wrong on our side.')
}
