import type { HttpContext } from '@adonisjs/core/http'
import { countsAsVisit } from '#domain/shared_profile'
import { countVisit, openShare } from '#services/profile_sharing'
import { countGuess, refuseGuessing } from '#start/limits/shared_profiles'

/**
 * A profile that a candidate shares, for whoever has the link. The headers and
 * that no cookie is set come from app/middleware/shared_profile_middleware.ts.
 */
export default class SharedProfilesController {
  async show(ctx: HttpContext) {
    const { request, params, inertia, auth, response } = ctx
    await refuseGuessing(ctx)
    const open = await openShare(String(params.token))
    if (!open) {
      await countGuess(ctx)
      // One page and one status, whatever the reason: that a link was ended is
      // news about its owner.
      response.status(404)
    } else if (
      auth.user?.id !== open.share.userId &&
      countsAsVisit({
        method: request.method(),
        userAgent: request.header('user-agent'),
        purpose: request.header('sec-purpose') ?? request.header('purpose'),
      })
    ) {
      await countVisit(open.share)
    }
    return inertia.render(
      'shared_profile',
      {
        page: open?.page ?? null,
        // Everybody gets the page of a stranger, so nothing of a visitor who is
        // signed in is on it, and the owner sees what others see.
        ...NOBODY,
      },
      { meta: META }
    )
  }
}

const NOBODY = {
  user: null,
  openReports: 0,
  unread: 0,
  companyNotice: null,
  workingFor: null,
  rights: [],
  flash: { success: null, error: null },
  errors: {},
}

/** Without a name: chat programs put this below the message with the link. */
const META = {
  title: 'Shared profile',
  description: 'A candidate shares a part of their profile on job-portal.',
  robots: 'noindex, nofollow, noarchive',
}
