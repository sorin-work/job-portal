import type { HttpContext } from '@adonisjs/core/http'
import vine from '@vinejs/vine'
import InvoicePayment from '#models/invoice_payment'
import PayoutAccount from '#models/payout_account'
import { mayFor } from '#services/company_people'
import MockPayments, { MOCK_ACTIONS, type MockAction } from '#services/payments/mock'
import { receivePaymentWebhook } from '#services/payments/events'
import { paymentProvider } from '#services/payments/registry'
import type User from '#models/user'

const actionValidator = vine.compile(
  vine.object({ action: vine.enum(Object.keys(MOCK_ACTIONS) as MockAction[]) })
)

/** The "hosted pages" of the test provider. Not there with a real one. */
export default class PaymentsMockController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const found = await find(auth.getUserOrFail(), params.kind, params.id)
    if (!found) return response.notFound()
    const { provider, back } = found
    const state = await provider.read(found.kind, params.id)
    return inertia.render('payments_mock', {
      kind: found.kind,
      id: params.id,
      back,
      status: state.status,
      checkout:
        'amount' in state
          ? {
              amount: state.amount,
              currency: state.currency,
              invoice: state.invoiceNumber,
            }
          : null,
      actions: provider
        .actionsFor(found.kind, state)
        .map((action) => ({ action, label: MOCK_ACTIONS[action] })),
    })
  }

  async store({ request, params, auth, response }: HttpContext) {
    const found = await find(auth.getUserOrFail(), params.kind, params.id)
    if (!found) return response.notFound()
    const { action } = await request.validateUsing(actionValidator)
    const { provider, kind, back } = found
    if (!provider.actionsFor(kind, await provider.read(kind, params.id)).includes(action)) {
      return response.redirect().back()
    }
    const event = await provider.act(params.id, action)
    await receivePaymentWebhook(provider, event.body, event.headers)
    return response.redirect().toPath(back)
  }
}

/** The mock provider, when it is in use and the page belongs to whoever asks. */
async function find(user: User, kind: string, id: string) {
  const provider = paymentProvider()
  if (!(provider instanceof MockPayments)) return null
  if (kind === 'account') {
    const account = await PayoutAccount.query()
      .where({ user_id: user.id, provider: provider.name, account_id: id })
      .first()
    return account && { provider, kind: 'account' as const, back: '/work/payouts/return' }
  }
  const payment = await InvoicePayment.query()
    .where({ provider: provider.name, session_id: id })
    .preload('invoice')
    .first()
  if (!payment || !(await mayFor(user, 'invoices.manage', payment.invoice.companyId))) return null
  const back = `/employer/work/invoices/${payment.invoiceId}/return`
  return { provider, kind: 'checkout' as const, back }
}
