import type { HttpContext } from '@adonisjs/core/http'
import { WorkRefused } from '#services/engagement_service'

/** Shared by the controllers around invoices and payouts. */

/** Runs it, and shows a refusal at the top of the next page. */
export async function orRefuse<Result>(
  { session }: HttpContext,
  work: () => Promise<Result>
): Promise<Result | null> {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof WorkRefused)) throw error
    session.flash('error', error.message)
    return null
  }
}

/**
 * Sends the browser to a page of the provider. Inertia posts in the
 * background, where a redirect to another site would be followed by fetch
 * and blocked; its own answer makes the browser itself go there.
 */
export function toProvider({ request, response, inertia }: HttpContext, url: string) {
  if (request.header('x-inertia')) return inertia.location(url)
  return response.redirect(url)
}
