import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { audit } from '#services/audit'
import {
  BILLING_PAGE,
  BillingRefused,
  openPortal,
  startCheckout,
} from '#services/billing/billing_service'
import { billing } from '#services/billing/registry'
import { PaymentProviderError } from '#services/payments/provider'
import { toProvider } from '#controllers/payments_http'
import { planPage } from '#presenters/plan_presenter'
import { choosePlanValidator } from '#validators/billing'

/**
 * The plan of a company, for its owners. Nothing about a card is entered or
 * shown here: that is on the pages of the provider.
 */
export default class BillingController {
  /**
   * Also where the provider sends people back to. That somebody comes back
   * proves nothing and changes nothing: the page waits for the event.
   */
  async show({ inertia, request, response, company, membership, auth }: HttpContext) {
    const inUse = billing()
    if (!inUse) return response.notFound()
    if (!membership.isOwner) return response.forbidden(OWNERS)
    return inertia.render('employer/billing', {
      ...(await planPage(company, inUse, { back: request.input('paid') === '1' })),
      canChoose: auth.user!.isVerified && !company.isSuspended,
    })
  }

  async checkout(ctx: HttpContext) {
    const { request, response, company, membership, auth } = ctx
    if (!billing()) return response.notFound()
    if (!membership.isOwner) return response.forbidden(OWNERS)
    if (company.isSuspended) return response.forbidden('Your company is suspended.')
    if (!auth.user!.isVerified) {
      ctx.session.flash('error', 'Confirm your email address before choosing a plan.')
      return response.redirect().toPath(BILLING_PAGE)
    }
    const { plan } = await request.validateUsing(choosePlanValidator)
    const url = await tryTo(ctx, () => startCheckout(company, plan))
    if (!url) return response.redirect().toPath(BILLING_PAGE)
    await audit(ctx, 'company.plan_choose', { companyId: company.id })
    return toProvider(ctx, url)
  }

  /** Open to a suspended company as well: it has to be able to cancel. */
  async portal(ctx: HttpContext) {
    const { response, company, membership } = ctx
    if (!billing()) return response.notFound()
    if (!membership.isOwner) return response.forbidden(OWNERS)
    const url = await tryTo(ctx, () => openPortal(company.id))
    if (!url) return response.redirect().toPath(BILLING_PAGE)
    await audit(ctx, 'company.plan_manage', { companyId: company.id })
    return toProvider(ctx, url)
  }
}

const OWNERS = 'Only owners can see and change the plan.'

/** Runs it, and shows a refusal at the top of the next page. */
async function tryTo({ session, company }: HttpContext, work: () => Promise<string>) {
  try {
    return await work()
  } catch (error) {
    if (error instanceof BillingRefused) {
      session.flash('error', error.message)
      return null
    }
    if (!(error instanceof PaymentProviderError)) throw error
    logger.warn({ err: error, company: company.id }, 'the provider for plans did not help')
    session.flash(
      'error',
      'The payment provider did not answer as it should. Nothing has changed; please try again in a few minutes.'
    )
    return null
  }
}
