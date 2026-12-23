import type { HttpContext } from '@adonisjs/core/http'
import OfferSigning from '#models/offer_signing'
import MockSigning from '#services/signing/mock'
import { signingProvider } from '#services/signing/registry'
import { receiveSigningWebhook } from '#services/signing/signing_service'
import { mockSigningValidator } from '#validators/offer'

/** The page of the test provider. Not there without it. */
export default class SigningMockController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const found = await findSession(auth.user!.id, params.session)
    if (!found) return response.notFound()
    return inertia.render('candidate/signing_mock', { session: params.session })
  }

  async store({ request, params, auth, response }: HttpContext) {
    const found = await findSession(auth.user!.id, params.session)
    if (!found) return response.notFound()
    const { outcome } = await request.validateUsing(mockSigningValidator)
    const event = found.provider.finish(
      params.session,
      outcome === 'sign'
        ? {
            status: 'signed',
            signedName: auth.user!.fullName,
            recordHash: found.signing.offer.recordHash,
          }
        : { status: 'refused', signedName: null, recordHash: null }
    )
    await receiveSigningWebhook(found.provider, event.body, event.headers)
    return response.redirect().toPath(`/offers/${found.signing.offerId}/signed`)
  }
}

/** The test provider, when it is in use and this session is the candidate's own. */
async function findSession(userId: number, sessionId: string) {
  const provider = signingProvider()
  if (!(provider instanceof MockSigning)) return null
  const signing = await OfferSigning.query()
    .where('provider', provider.name)
    .where('session_id', sessionId)
    .where('status', 'pending')
    .whereHas('offer', (q) => q.whereHas('application', (a) => a.where('candidate_id', userId)))
    .preload('offer')
    .first()
  return signing && { provider, signing }
}
