import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Invoice from '#models/invoice'
import { UNDER_WAY } from '#domain/invoices'
import { paymentProvider } from '#services/payments/registry'

/**
 * Whether an account has to wait with its deletion, because the site would
 * forget where to send the money. Locks the invoices, so that nobody starts to
 * pay one before the account is gone.
 *
 * Otherwise nothing has to be done here. Invoices are records both parties
 * have to keep by law, so they stay as they were issued, with the name and
 * the details printed on them, and the foreign key takes away the link to
 * the account. The ledger names nobody. The billing details and the number of
 * the payout account go with the account; the account at the provider belongs
 * to the person and stays theirs.
 */
export async function moneyOnItsWay(userId: number, trx: TransactionClientContract) {
  const invoices = await Invoice.query({ client: trx })
    .where('contractor_id', userId)
    .orderBy('id')
    .forUpdate()
    .preload('payments')
    .preload('payouts')
  const pretending = paymentProvider()?.test ?? false
  return invoices.some(({ test, heldAt, payments, payouts }) => {
    // Pretended money is nobody's, once the site takes real payments.
    if (test && !pretending) return false
    // With a transfer made, a refund or a dispute is between the site and the
    // company, and may stay open for good. Nobody has to keep an account for it.
    const sent = payouts.some(({ status }) => status === 'sent' || status === 'review')
    return (
      (heldAt !== null && !sent) ||
      payments.some(({ status }) => UNDER_WAY.includes(status)) ||
      payouts.some(({ status }) => ['waiting', 'sending', 'failed'].includes(status))
    )
  })
}
