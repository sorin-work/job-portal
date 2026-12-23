import type { HttpContext } from '@adonisjs/core/http'
import { errors as httpErrors } from '@adonisjs/core'
import { errors as lucidErrors } from '@adonisjs/lucid'
import { errors as vineErrors } from '@vinejs/vine'

/**
 * Everything the API refuses, in one format:
 *
 *   { "error": { "code": "not_found", "message": "…" } }
 *
 * The code is for programs and stays; the message is for people and may change.
 */
export const API_ERRORS = {
  invalid_request: 400,
  token_in_url: 400,
  missing_token: 401,
  invalid_token: 401,
  token_revoked: 401,
  token_expired: 401,
  token_maker_left: 401,
  insufficient_scope: 403,
  company_suspended: 403,
  not_found: 404,
  read_only: 405,
  application_erased: 410,
  rate_limited: 429,
  server_error: 500,
} as const
export type ApiErrorCode = keyof typeof API_ERRORS

export class ApiError extends Error {
  readonly status: number

  constructor(
    readonly code: ApiErrorCode,
    message: string,
    /** The parameter it is about. */
    readonly parameter?: string
  ) {
    super(message)
    this.status = API_ERRORS[code]
  }
}

export function isApiRequest({ request }: Pick<HttpContext, 'request'>) {
  return request.url().startsWith('/api/')
}

/** On every answer of the API, the good and the bad ones. */
export function apiHeaders({ response }: Pick<HttpContext, 'response'>) {
  response.header('cache-control', 'private, no-store')
  response.header('x-robots-tag', 'noindex, nofollow')
  // From shield on all other routes, which the API goes without.
  response.header('x-content-type-options', 'nosniff')
  response.header('strict-transport-security', 'max-age=15552000')
}

function toApiError(error: unknown, { request }: HttpContext): ApiError {
  if (error instanceof ApiError) return error
  if (error instanceof vineErrors.E_VALIDATION_ERROR) {
    const [first] = error.messages as Array<{ field: string; message: string }>
    return new ApiError('invalid_request', `${first.message}.`, first.field)
  }
  if (error instanceof httpErrors.E_ROUTE_NOT_FOUND) {
    return ['GET', 'HEAD'].includes(request.method())
      ? new ApiError('not_found', 'There is nothing at this address.')
      : new ApiError('read_only', 'This API only reads. Use GET.')
  }
  if (error instanceof lucidErrors.E_ROW_NOT_FOUND) {
    return new ApiError('not_found', 'There is no such record.')
  }
  // Nothing about it goes out. It is in the log.
  return new ApiError('server_error', 'Something went wrong on our side. Try again later.')
}

export function answerApiError(error: unknown, ctx: HttpContext) {
  const { status, code, message, parameter } = toApiError(error, ctx)
  apiHeaders(ctx)
  if (status === 401) ctx.response.header('www-authenticate', 'Bearer')
  if (status === 405) ctx.response.header('allow', 'GET, HEAD')
  return ctx.response
    .status(status)
    .json({ error: { code, message, ...(parameter ? { parameter } : {}) } })
}
