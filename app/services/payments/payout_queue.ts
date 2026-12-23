import { randomUUID } from 'node:crypto'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Invoice from '#models/invoice'
import type InvoicePayment from '#models/invoice_payment'
import Payout from '#models/payout'
import { defineJob } from '#services/background/queue'

/** Sends a payout, or finds out why it has to wait. */
export const payoutJob = defineJob<{ payoutId: number }>('payout', {
  // The scheduler takes over after that; see keepMoneyMoving.
  retryAfter: [1, 5, 15, 60],
  async run({ payoutId }) {
    // Not at the top: that file needs this one.
    const { sendPayout } = await import('#services/payments/payout_service')
    await sendPayout(payoutId)
  },
})

export function queuePayout(payoutId: number, trx?: TransactionClientContract) {
  return payoutJob.add({ payoutId }, { client: trx, key: `payout:${payoutId}` })
}

/** The contractor's share of a payment that has arrived. Part of writing that down. */
export async function createPayout(
  invoice: Invoice,
  payment: InvoicePayment,
  trx: TransactionClientContract
) {
  const payout = await Payout.create(
    {
      invoiceId: invoice.id,
      paymentId: payment.id,
      reference: randomUUID(),
      status: 'waiting',
      problem: null,
      amount: invoice.subtotal,
      currency: invoice.currency,
      reversed: 0,
    },
    { client: trx }
  )
  await queuePayout(payout.id, trx)
}
