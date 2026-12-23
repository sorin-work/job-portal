import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { WebhookRejected } from '#services/identity/provider'
import { signingProvider } from '#services/signing/registry'
import { receiveSigningWebhook } from '#services/signing/signing_service'

export default class SigningWebhookController {
  /** Without a CSRF token or a session: the signature over the raw body proves the sender. */
  async handle({ request, response, params }: HttpContext) {
    const provider = signingProvider()
    if (!provider || provider.name !== params.provider) return response.notFound()
    try {
      await receiveSigningWebhook(provider, request.raw() ?? '', request.headers())
    } catch (error) {
      if (!(error instanceof WebhookRejected)) throw error
      logger.warn({ provider: provider.name, why: error.message }, 'signing webhook refused')
      return response.badRequest({ error: 'invalid signature' })
    }
    return { received: true }
  }
}
