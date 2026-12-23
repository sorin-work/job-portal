import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { receiveBillingWebhook } from '#services/billing/events'
import { billing } from '#services/billing/registry'
import { WebhookRejected } from '#services/identity/provider'

export default class BillingWebhookController {
  /**
   * Has no CSRF token and no session; the signature over the body exactly as
   * it arrived proves the sender. Only stores the event: Stripe lets whoever
   * has just paid wait for this answer.
   */
  async handle({ request, response, params }: HttpContext) {
    const provider = billing()?.provider
    if (!provider || provider.name !== params.provider) return response.notFound()
    try {
      await receiveBillingWebhook(provider, request.raw() ?? '', request.headers())
    } catch (error) {
      if (!(error instanceof WebhookRejected)) throw error
      logger.warn({ provider: provider.name, why: error.message }, 'billing webhook refused')
      return response.badRequest({ error: 'invalid signature' })
    }
    return { received: true }
  }
}
