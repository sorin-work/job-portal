import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import type Invoice from '#models/invoice'
import type User from '#models/user'
import { CREDIT_REASON_MAX } from '#domain/invoices'
import { parsePage } from '#domain/paging'
import { draftRow, invoiceDetail, invoiceRow } from '#presenters/invoice_presenter'
import { audit } from '#services/audit'
import { refuseOwn, findForCompany } from '#services/engagement_service'
import {
  billingDetails,
  creditInvoice,
  drafts,
  findInvoice,
  issueInvoice,
  listInvoices,
  markPaidOutside,
  saveBillingDetails,
  undoPaidOutside,
} from '#services/invoice_service'
import { startPayment, syncPayment } from '#services/payments/payment_service'
import { payoutReadiness } from '#services/payments/payout_accounts'
import { PaymentProviderError } from '#services/payments/provider'
import { paymentProvider } from '#services/payments/registry'
import { orRefuse, toProvider } from '#controllers/payments_http'
import {
  billingDetailsValidator,
  creditInvoiceValidator,
  issueInvoiceValidator,
} from '#validators/invoice'

/** Invoices as the company sees them. Its owners pay them and take them back. */
export default class EmployerInvoicesController {
  async index({ inertia, request, company, membership, auth }: HttpContext) {
    const whose = { companyId: company.id }
    const [next, page, details] = await Promise.all([
      drafts(whose),
      listInvoices(whose, parsePage(request.input('page'))),
      billingDetails(whose),
    ])
    return inertia.render('employer/work/invoices', {
      // Nobody makes the invoice for their own work on this side.
      drafts: next
        .filter(({ engagement }) => engagement.contractorId !== auth.user!.id)
        .map((draft) => draftRow(draft, 'company')),
      invoices: page.all().map((invoice) => invoiceRow(invoice, 'company')),
      meta: { currentPage: page.currentPage, lastPage: page.lastPage },
      details,
      canManage: membership.isOwner,
    })
  }

  async store(ctx: HttpContext) {
    const { request, response, company, auth, session } = ctx
    const { engagementId, weeks } = await request.validateUsing(issueInvoiceValidator)
    const engagement = await findForCompany(company.id, engagementId)
    const invoice = await orRefuse(ctx, () => {
      refuseOwn(engagement, auth.user!)
      return issueInvoice(engagement.id, auth.user!, weeks)
    })
    if (!invoice) return response.redirect().toPath('/employer/work/invoices')
    await audit(ctx, 'work.invoice_issue', {
      companyId: company.id,
      subject: { type: 'invoice', id: invoice.id },
      meta: { label: invoice.label, total: invoice.total, currency: invoice.currency },
    })
    session.flash('success', `Invoice ${invoice.label} is issued. The contractor gets an email.`)
    return toInvoice(ctx, invoice)
  }

  async details(ctx: HttpContext) {
    const { request, response, company, membership, session } = ctx
    if (!membership.isOwner) return response.forbidden(OWNERS)
    const { details } = await request.validateUsing(billingDetailsValidator)
    await saveBillingDetails({ companyId: company.id }, details)
    await audit(ctx, 'work.billing_details', { companyId: company.id })
    session.flash('success', 'Saved. The next invoices say so.')
    return response.redirect().toPath('/employer/work/invoices')
  }

  async show({ inertia, params, company, membership, auth }: HttpContext) {
    const invoice = await findInvoice({ companyId: company.id }, params.id)
    const provider = paymentProvider()
    const payable =
      provider?.test === invoice.test &&
      provider.takes(invoice.currency) &&
      invoice.status === 'open'
    const readiness = payable ? await payoutReadiness(invoice.contractorId, provider) : null
    return inertia.render('employer/work/invoice', {
      invoice: invoiceDetail(invoice, 'company'),
      canManage: membership.isOwner && invoice.contractorId !== auth.user!.id,
      reasonMax: CREDIT_REASON_MAX,
      online: readiness && { provider: provider!.label, ready: readiness.ready },
    })
  }

  /** Sends an owner to the provider's page. */
  async pay(ctx: HttpContext) {
    const { params, response, company, membership, auth, session } = ctx
    if (!membership.isOwner) return response.forbidden(OWNERS)
    const invoice = await findInvoice({ companyId: company.id }, params.id)
    let url: string | null | undefined
    try {
      url = await orRefuse(ctx, async () => {
        const page = await startPayment(invoice.id, auth.user!)
        if (!page) session.flash('success', 'There is nothing to pay: the money is on its way.')
        return page
      })
    } catch (error) {
      if (!(error instanceof PaymentProviderError)) throw error
      logger.warn({ err: error, invoice: invoice.id }, 'could not start a payment')
      session.flash(
        'error',
        'The payment provider did not answer as it should. Nothing was paid; please try again in a few minutes.'
      )
    }
    if (!url) return toInvoice(ctx, invoice)
    await audit(ctx, 'work.invoice_pay', {
      companyId: company.id,
      subject: { type: 'invoice', id: invoice.id },
      meta: { label: invoice.label, total: invoice.total, currency: invoice.currency },
    })
    return toProvider(ctx, url)
  }

  /**
   * Where the provider sends the browser afterwards. Anyone in the company can
   * open this address, so it proves nothing: the provider is asked.
   */
  async return(ctx: HttpContext) {
    const { params, company, session } = ctx
    const invoice = await findInvoice({ companyId: company.id }, params.id)
    const payment = invoice.payments.at(-1)
    let status = payment?.status
    if (payment) {
      try {
        await syncPayment(payment)
        await payment.refresh()
        status = payment.status
      } catch (error) {
        if (!(error instanceof PaymentProviderError)) throw error
        // The event brings the news; no reason to bother anybody.
        logger.warn({ err: error, invoice: invoice.id }, 'could not ask about a payment')
      }
    }
    if (status === 'paid') session.flash('success', 'Thank you, the payment has arrived.')
    else if (status === 'processing') {
      session.flash('success', 'Thank you. The bank needs a few days to send the money.')
    } else if (status === 'failed') session.flash('error', 'The payment has failed.')
    return toInvoice(ctx, invoice)
  }

  async paidOutside(ctx: HttpContext) {
    return change(ctx, 'work.invoice_outside', markPaidOutside, 'Marked as paid.')
  }

  async undoPaidOutside(ctx: HttpContext) {
    return change(ctx, 'work.invoice_outside_undo', undoPaidOutside, 'The invoice is open again.')
  }

  async credit(ctx: HttpContext) {
    const { reason } = await ctx.request.validateUsing(creditInvoiceValidator)
    return change(
      ctx,
      'work.invoice_credit',
      (invoice, actor) => creditInvoice(invoice, actor, reason),
      'The invoice is taken back. Its weeks can go on a new one.'
    )
  }
}

const OWNERS = 'Only owners can do this.'

function toInvoice({ response }: HttpContext, { id }: { id: number }) {
  return response.redirect().toPath(`/employer/work/invoices/${id}`)
}

/** What the owners do with an invoice that is not paid at the provider. */
async function change(
  ctx: HttpContext,
  action: Parameters<typeof audit>[1],
  work: (invoice: Invoice, actor: User) => Promise<unknown>,
  message: string
) {
  const { params, response, company, membership, auth, session } = ctx
  if (!membership.isOwner) return response.forbidden(OWNERS)
  const invoice = await findInvoice({ companyId: company.id }, params.id)
  let done = false
  try {
    await orRefuse(ctx, async () => {
      await work(invoice, auth.user!)
      done = true
    })
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error
    logger.warn({ err: error, invoice: invoice.id }, 'could not close a payment')
    session.flash(
      'error',
      'Somebody has opened the page to pay this invoice, and the provider does not answer. Please try again in a few minutes.'
    )
  }
  if (done) {
    await audit(ctx, action, {
      companyId: company.id,
      subject: { type: 'invoice', id: invoice.id },
      meta: { label: invoice.label, total: invoice.total, currency: invoice.currency },
    })
    session.flash('success', message)
  }
  return toInvoice(ctx, invoice)
}
