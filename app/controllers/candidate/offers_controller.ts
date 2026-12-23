import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { sendRecord } from '#controllers/employer/offers_controller'
import {
  OfferRefused,
  acceptByTyping,
  declineOffer,
  findForCandidate,
} from '#services/offer_service'
import { offerPageForCandidate, printedOffer } from '#presenters/offer_presenter'
import { SigningProviderError } from '#services/signing/provider'
import { settleSigningOf, startSigning } from '#services/signing/signing_service'
import { acceptOfferValidator, declineOfferValidator } from '#validators/offer'

/** An offer for the candidate who got it, and their answer. */
export default class OffersController {
  async show({ inertia, params, auth }: HttpContext) {
    const offer = await findForCandidate(auth.user!.id, params.id)
    return inertia.render('candidate/offer', await offerPageForCandidate(offer, auth.user!))
  }

  async accept(ctx: HttpContext) {
    const { request, auth } = ctx
    const offer = await findForCandidate(auth.user!.id, ctx.params.id)
    const { name, hash } = await request.validateUsing(acceptOfferValidator)
    return this.#answer(
      ctx,
      offer.id,
      'You accepted the offer. The company knows, and you get an email.',
      () => acceptByTyping(offer, auth.user!, name, hash)
    )
  }

  async decline(ctx: HttpContext) {
    const { request, auth } = ctx
    const offer = await findForCandidate(auth.user!.id, ctx.params.id)
    const { reason } = await request.validateUsing(declineOfferValidator)
    return this.#answer(ctx, offer.id, 'You declined the offer. The company knows.', () =>
      declineOffer(offer, auth.user!, reason ?? null)
    )
  }

  /** To the page of the signing provider the offer was sent with. */
  async sign({ params, auth, request, response, inertia, session }: HttpContext) {
    const offer = await findForCandidate(auth.user!.id, params.id)
    try {
      const url = await startSigning(offer, auth.user!)
      if (url) {
        // The browser itself has to go there, see IdentityController.
        return request.header('x-inertia') ? inertia.location(url) : response.redirect(url)
      }
    } catch (error) {
      if (error instanceof OfferRefused) session.flash('error', error.message)
      else if (error instanceof SigningProviderError) {
        logger.warn({ err: error }, 'could not start a signature')
        session.flash('error', 'The signing service did not answer. Please try again in a minute.')
      } else throw error
    }
    return response.redirect().toPath(`/offers/${offer.id}`)
  }

  /** Where the provider sends the browser afterwards. It proves nothing, so we ask. */
  async signed({ params, auth, response, session }: HttpContext) {
    const offer = await findForCandidate(auth.user!.id, params.id)
    try {
      await settleSigningOf(offer)
    } catch (error) {
      if (!(error instanceof SigningProviderError) && !(error instanceof OfferRefused)) throw error
      logger.warn({ err: error }, 'could not ask about a signature')
      session.flash('error', 'We have not heard from the signing service yet. Look again soon.')
    }
    return response.redirect().toPath(`/offers/${offer.id}`)
  }

  async print({ inertia, params, auth, response }: HttpContext) {
    const offer = await findForCandidate(auth.user!.id, params.id)
    if (!offer.acceptedAt) return response.notFound()
    return inertia.render('offers/print', printedOffer(offer, `/offers/${offer.id}`))
  }

  async record({ params, auth, response }: HttpContext) {
    return sendRecord(await findForCandidate(auth.user!.id, params.id), response)
  }

  async #answer(
    { response, session }: HttpContext,
    id: number,
    done: string,
    work: () => Promise<boolean>
  ) {
    try {
      await work()
      session.flash('success', done)
    } catch (error) {
      if (!(error instanceof OfferRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/offers/${id}`)
  }
}
