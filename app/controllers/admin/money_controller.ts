import type { HttpContext } from '@adonisjs/core/http'
import Invoice from '#models/invoice'
import { LEDGER_ACCOUNTS, LEDGER_ACCOUNT_KEYS } from '#domain/ledger'
import { audit } from '#services/audit'
import { balances, checkLedger } from '#services/payments/ledger'
import { release, releaseProblem } from '#services/payments/payment_service'
import { retryPayout } from '#services/payments/payout_service'
import { paymentProvider, platformFee } from '#services/payments/registry'
import { orRefuse } from '#controllers/payments_http'

const SHOWN = 100

/** The ledger, and the invoices whose money needs a person. */
export default class AdminMoneyController {
  async index({ inertia }: HttpContext) {
    const provider = paymentProvider()
    const [accounts, check, troubled] = await Promise.all([
      balances(),
      checkLedger(),
      Invoice.query()
        .where((q) =>
          q
            .whereNotNull('held_at')
            .orWhereHas('payouts', (payout) => payout.whereIn('status', ['failed', 'review']))
        )
        .preload('payouts')
        .preload('payments', (q) => q.preload('reversals'))
        .orderBy('id', 'desc')
        .limit(SHOWN),
    ])
    return inertia.render('admin/money', {
      provider: provider && { label: provider.label, test: provider.test },
      fee: platformFee(),
      names: LEDGER_ACCOUNT_KEYS.map((key) => ({ key, name: LEDGER_ACCOUNTS[key] })),
      balances: accounts,
      check: { transactions: check.transactions, problems: check.problems.slice(0, SHOWN) },
      troubled: await Promise.all(
        troubled.map(async (invoice) => {
          const payout = invoice.payouts.findLast(
            ({ status }) => status !== 'reversed' && status !== 'cancelled'
          )
          return {
            id: invoice.id,
            label: invoice.label,
            currency: invoice.currency,
            total: invoice.total,
            test: invoice.test,
            held: invoice.heldAt !== null,
            problem: invoice.heldAt ? await releaseProblem(invoice) : null,
            payments: invoice.payments
              .filter(({ status }) => status === 'paid')
              .map((payment) => ({
                // By this number the provider's own pages find it.
                id: payment.providerPaymentId,
                amount: payment.received!,
                currency: payment.receivedCurrency!,
                matched: payment.matched!,
                reversals: payment.reversals.map(({ id, kind, state, amount, undecided }) => ({
                  id,
                  kind,
                  state,
                  amount,
                  undecided,
                })),
              })),
            payout: payout && {
              id: payout.id,
              status: payout.status,
              amount: payout.amount,
              reversed: payout.reversed,
              transfer: payout.transferId,
            },
          }
        })
      ),
    })
  }

  async release(ctx: HttpContext) {
    const { params, response, session } = ctx
    const invoice = await Invoice.findOrFail(params.id)
    const done = await orRefuse(ctx, async () => {
      await release(invoice.id)
      return true
    })
    if (done) {
      await audit(ctx, 'admin.invoice_release', {
        companyId: invoice.companyId,
        subject: { type: 'invoice', id: invoice.id },
        meta: { label: invoice.label },
      })
      session.flash('success', `Invoice ${invoice.label} goes on.`)
    }
    return response.redirect().toPath('/admin/money')
  }

  async retry(ctx: HttpContext) {
    const { params, response, session } = ctx
    const done = await orRefuse(ctx, async () => {
      await retryPayout(Number(params.id))
      return true
    })
    if (done) {
      await audit(ctx, 'admin.payout_retry', { subject: { type: 'payout', id: Number(params.id) } })
      session.flash('success', 'It is sent again.')
    }
    return response.redirect().toPath('/admin/money')
  }
}
