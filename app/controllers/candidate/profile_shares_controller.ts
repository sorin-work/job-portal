import type { HttpContext } from '@adonisjs/core/http'
import { USUAL_CHOICE } from '#domain/shared_profile'
import { serializeShare } from '#presenters/profile_share_presenter'
import {
  ShareRefused,
  changeShare,
  createShare,
  endShare,
  factsOf,
  sharesOf,
  workingShare,
} from '#services/profile_sharing'
import { profileShareValidator, toShareInput } from '#validators/profile_share'

/** The links to a candidate's own profile. The page they lead to has its own controller. */
export default class ProfileSharesController {
  async index({ inertia, auth }: HttpContext) {
    const shares = await sharesOf(auth.getUserOrFail().id)
    return inertia.render('candidate/profile_shares', {
      shares: shares.map((share) => serializeShare(share)),
    })
  }

  async create({ inertia, auth }: HttpContext) {
    return inertia.render('candidate/profile_share', {
      share: null,
      shows: USUAL_CHOICE,
      facts: await factsOf(auth.getUserOrFail()),
    })
  }

  async store(ctx: HttpContext) {
    const data = await ctx.request.validateUsing(profileShareValidator)
    return this.#save(ctx, async (userId) => {
      await createShare(userId, toShareInput(data))
      return 'The link works. Copy it below and send it to whom you like.'
    })
  }

  async edit({ inertia, params, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const share = serializeShare(await workingShare(user.id, Number(params.id)))
    return inertia.render('candidate/profile_share', {
      share,
      shows: share.shows,
      facts: await factsOf(user),
    })
  }

  async update(ctx: HttpContext) {
    const data = await ctx.request.validateUsing(profileShareValidator)
    return this.#save(ctx, async (userId) => {
      await changeShare(userId, Number(ctx.params.id), toShareInput(data))
      return 'Saved. Whoever opens the link from now on sees the change.'
    })
  }

  async end({ params, auth, response, session }: HttpContext) {
    await endShare(auth.getUserOrFail().id, Number(params.id))
    session.flash('success', 'The link is ended. Whoever opens it finds nothing there.')
    return response.redirect().toPath('/profile/shared')
  }

  async #save(ctx: HttpContext, work: (userId: number) => Promise<string>) {
    const { auth, response, session } = ctx
    try {
      session.flash('success', await work(auth.getUserOrFail().id))
    } catch (error) {
      if (!(error instanceof ShareRefused)) throw error
      if (error.field === 'form') session.flash('error', error.message)
      else session.flashErrors({ [error.field]: error.message })
      return response.redirect().back()
    }
    return response.redirect().toPath('/profile/shared')
  }
}
