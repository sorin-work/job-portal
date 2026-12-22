import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { WebhookRejected } from '#services/identity/provider'
import { identityProvider } from '#services/identity/registry'
import { receiveWebhook } from '#services/identity/verification_service'

export default class IdentityWebhookController {
  /**
   * Has no CSRF token and no session; the signature over the body exactly
   * as it arrived is what proves the sender. An unknown session gets the
   * same answer as a known one.
   */
  async handle({ request, response, params }: HttpContext) {
    const provider = identityProvider()
    if (!provider || provider.name !== params.provider) return response.notFound()
    try {
      await receiveWebhook(provider, request.raw() ?? '', request.headers())
    } catch (error) {
      if (!(error instanceof WebhookRejected)) throw error
      logger.warn({ provider: provider.name, why: error.message }, 'identity webhook refused')
      return response.badRequest({ error: 'invalid signature' })
    }
    return { received: true }
  }
}
