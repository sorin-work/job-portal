import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { COUNTRY_CODES, countryName } from '#domain/countries'
import { parsePage } from '#domain/paging'
import { draftRow, invoiceDetail, invoiceRow } from '#presenters/invoice_presenter'
import { findForContractor } from '#services/engagement_service'
import {
  billingDetails,
  drafts,
  findInvoice,
  issueInvoice,
  listInvoices,
  saveBillingDetails,
} from '#services/invoice_service'
import {
  accountPage,
  payoutReadiness,
  refreshAccountOf,
  setUpAccount,
} from '#services/payments/payout_accounts'
import { PaymentProviderError } from '#services/payments/provider'
import { paymentProvider } from '#services/payments/registry'
import { orRefuse, toProvider } from '#controllers/payments_http'
import {
  billingDetailsValidator,
  issueInvoiceValidator,
  payoutAccountValidator,
} from '#validators/invoice'

const HOME = '/work/invoices'
const NO_ANSWER =
  'The payment provider did not answer as it should. Nothing is lost; please try again in a few minutes.'

/**
 * What somebody has earned, and where the money goes. Open to every account,
 * like the hours: an admin can be a contractor of the site's own company.
 */
export default class ContractorInvoicesController {
  async index({ inertia, request, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const whose = { contractorId: user.id }
    const provider = paymentProvider()
    const [next, page, details, readiness] = await Promise.all([
      drafts(whose),
      listInvoices(whose, parsePage(request.input('page'))),
      billingDetails({ userId: user.id }),
      provider && payoutReadiness(user.id, provider),
    ])
    return inertia.render('candidate/work/invoices', {
      drafts: next.map((draft) => draftRow(draft, 'contractor')),
      invoices: page.all().map((invoice) => invoiceRow(invoice, 'contractor')),
      meta: { currentPage: page.currentPage, lastPage: page.lastPage },
      details,
      payouts:
        provider && readiness
          ? {
              provider: provider.label,
              test: provider.test,
              identity: readiness.identity,
              /** Checks are made on the profile, which only candidates have. */
              canVerify: user.isCandidate,
              account: readiness.account,
              country: readiness.country,
              countries: COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort(
                (a, b) => a.name.localeCompare(b.name)
              ),
            }
          : null,
    })
  }

  async store(ctx: HttpContext) {
    const { request, response, auth, session } = ctx
    const user = auth.getUserOrFail()
    const { engagementId, weeks } = await request.validateUsing(issueInvoiceValidator)
    const engagement = await findForContractor(user.id, engagementId)
    const invoice = await orRefuse(ctx, () => issueInvoice(engagement.id, user, weeks))
    if (!invoice) return response.redirect().toPath(HOME)
    session.flash('success', `Invoice ${invoice.label} is issued. The company gets an email.`)
    return response.redirect().toPath(`${HOME}/${invoice.id}`)
  }

  async show({ inertia, params, auth }: HttpContext) {
    const invoice = await findInvoice({ contractorId: auth.user!.id }, params.id)
    return inertia.render('candidate/work/invoice', {
      invoice: invoiceDetail(invoice, 'contractor'),
    })
  }

  async details({ request, response, auth, session }: HttpContext) {
    const { details } = await request.validateUsing(billingDetailsValidator)
    await saveBillingDetails({ userId: auth.user!.id }, details)
    session.flash('success', 'Saved. The next invoices say so.')
    return response.redirect().toPath(HOME)
  }

  /** Makes an account at the provider, or goes on with it. */
  async setUp(ctx: HttpContext) {
    const { request, response, auth } = ctx
    const provider = paymentProvider()
    if (!provider) return response.notFound()
    const { country } = await request.validateUsing(payoutAccountValidator)
    return open(ctx, () => setUpAccount(auth.getUserOrFail(), country, provider))
  }

  /** A fresh link to the provider, also when the one it gave out was used before. */
  async open(ctx: HttpContext) {
    const { request, response, auth } = ctx
    const provider = paymentProvider()
    if (!provider) return response.notFound()
    const { accountId, account } = await payoutReadiness(auth.user!.id, provider)
    if (!accountId || account === 'closed') return response.redirect().toPath(HOME)
    const page = request.input('page') === 'dashboard' ? 'dashboard' : 'setup'
    return open(ctx, () => accountPage(accountId, page, provider))
  }

  /** Coming back proves nothing, so the provider is asked. */
  async return({ response, auth, session }: HttpContext) {
    const provider = paymentProvider()
    if (!provider) return response.notFound()
    try {
      await refreshAccountOf(auth.user!.id, provider)
    } catch (error) {
      if (!(error instanceof PaymentProviderError)) throw error
      logger.warn({ err: error }, 'could not ask about a payout account')
      session.flash('error', NO_ANSWER)
    }
    return response.redirect().toPath(HOME)
  }
}

async function open(ctx: HttpContext, link: () => Promise<string>) {
  try {
    return toProvider(ctx, await link())
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error
    logger.warn({ err: error }, 'could not open a payout account')
    ctx.session.flash(
      'error',
      error.nothingHappened
        ? 'The payment provider has refused this. Maybe it does not pay out to your country.'
        : NO_ANSWER
    )
    return ctx.response.redirect().toPath(HOME)
  }
}
