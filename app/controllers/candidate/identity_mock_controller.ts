import type { HttpContext } from '@adonisjs/core/http'
import IdentityVerification from '#models/identity_verification'
import MockIdentity from '#services/identity/mock'
import { identityProvider } from '#services/identity/registry'
import { receiveWebhook } from '#services/identity/verification_service'
import { mockOutcomeValidator } from '#validators/identity'

/**
 * The "hosted page" of the test provider. Not there with a real one.
 */
export default class IdentityMockController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const found = await findSession(auth.user!.id, params.session)
    if (!found) return response.notFound()
    return inertia.render('candidate/identity_mock', { session: params.session })
  }

  async store({ request, params, auth, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const provider = await findSession(user.id, params.session)
    if (!provider) return response.notFound()
    const { outcome } = await request.validateUsing(mockOutcomeValidator)

    const [first, ...rest] = user.fullName.split(' ')
    const event = provider.finish(
      params.session,
      {
        matches: {
          status: 'verified' as const,
          reason: null,
          name: { first, last: rest.join(' ') },
        },
        differs: {
          status: 'verified' as const,
          reason: null,
          name: { first: 'Robin', last: 'Somebody-Else' },
        },
        failed: { status: 'failed' as const, reason: 'document_expired' as const },
        processing: { status: 'processing' as const, reason: null },
      }[outcome]
    )
    await receiveWebhook(provider, event.body, event.headers)
    return response.redirect('/profile/identity/return')
  }
}

/**
 * The mock provider, when it is in use and this session is the candidate's
 * own and not finished.
 */
async function findSession(userId: number, sessionId: string) {
  const provider = identityProvider()
  if (!(provider instanceof MockIdentity)) return null
  const check = await IdentityVerification.query()
    .where('user_id', userId)
    .where('provider', provider.name)
    .where('provider_session_id', sessionId)
    .whereIn('status', ['pending', 'processing', 'failed'])
    .first()
  return check ? provider : null
}
