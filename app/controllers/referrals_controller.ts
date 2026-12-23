import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import { parseJobRef } from '#domain/job_ref'
import { referralsOfUser } from '#presenters/referral_presenter'
import { forgetReferral } from '#services/referral_cookie'
import { ReferralRefused, createLink, openLink } from '#services/referral_service'

/** Personal links to adverts, for whoever makes them and whoever opens them. */
export default class ReferralsController {
  async index({ inertia, auth }: HttpContext) {
    return inertia.render('referrals', { links: await referralsOfUser(auth.getUserOrFail()) })
  }

  /** Makes the link, or finds the one there is: a second click does no harm. */
  async store({ params, auth, response, session }: HttpContext) {
    const ref = parseJobRef(params.ref)
    const job =
      ref &&
      (await Job.query()
        .withScopes((scopes) => scopes.listed())
        .where('jobs.id', ref.id)
        .first())
    if (!job) return response.notFound()
    try {
      await createLink(auth.getUserOrFail(), job)
    } catch (error) {
      if (!(error instanceof ReferralRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(job.path)
  }

  /**
   * Somebody opened a link. It always leads to the advert, whose page decides
   * if there is anything to see; whether the link is good for something is
   * not said.
   */
  async open(ctx: HttpContext) {
    const { params, response, session } = ctx
    const ref = parseJobRef(params.ref)
    if (!ref) return response.notFound()
    if ((await openLink(ctx, ref.id, params.code)) === 'own') {
      session.flash('success', 'This is your own link. Send it to somebody who fits the job.')
    }
    response.header('cache-control', 'private, no-store')
    return response.redirect().toPath(`/jobs/${params.ref}`)
  }

  async forget(ctx: HttpContext) {
    const ref = parseJobRef(ctx.params.ref)
    if (!ref) return ctx.response.notFound()
    forgetReferral(ctx, ref.id)
    ctx.session.flash('success', 'Forgotten. Nobody is told that you used the link.')
    return ctx.response.redirect().toPath(`/jobs/${ctx.params.ref}`)
  }
}
