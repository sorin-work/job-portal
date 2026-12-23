import type { IncomingHttpHeaders } from 'node:http'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import InvoicePayment from '#models/invoice_payment'
import PayoutAccount from '#models/payout_account'
import { defineJob } from '#services/background/queue'
import { syncPayment } from '#services/payments/payment_service'
import { refreshAccount } from '#services/payments/payout_accounts'
import { syncTransfer } from '#services/payments/payout_service'
import type { PaymentEvent, PaymentProvider } from '#services/payments/provider'
import { paymentProvider } from '#services/payments/registry'

/**
 * Events of the payment provider. They come late, twice and in any order, so
 * one only says what to ask about. Before the answer to the provider an event
 * is stored together with the job for it, so none is lost and none counts twice.
 */

const KEEP_DAYS = 90

export async function receivePaymentWebhook(
  provider: PaymentProvider,
  rawBody: string,
  headers: IncomingHttpHeaders
) {
  const event = provider.parseWebhook(rawBody, headers)
  if (!event) return
  await db.transaction(async (trx) => {
    await trx.rawQuery(
      `INSERT INTO payment_events (provider, event_id, about, received_at)
       VALUES (?, ?, ?, now()) ON CONFLICT (provider, event_id) DO NOTHING`,
      [provider.name, event.id, JSON.stringify(event.about)]
    )
    const row = await trx
      .from('payment_events')
      .where({ provider: provider.name, event_id: event.id })
      .firstOrFail()
    // Sent again because we never said that we have it, or because the job failed.
    if (!row.processed_at) await queueEvent(row.id, trx)
  })
}

function queueEvent(id: number, client?: TransactionClientContract) {
  // A key per event and not per payment: a job that is running may have asked
  // the provider before this event happened.
  return paymentEventJob.add({ eventId: id }, { client, key: `payment-event:${id}` })
}

export const paymentEventJob = defineJob<{ eventId: number }>('payment_event', {
  retryAfter: [1, 5, 15, 60, 240],
  async run({ eventId }) {
    const row = await db.from('payment_events').where('id', eventId).first()
    const provider = paymentProvider()
    if (!row || row.processed_at || provider?.name !== row.provider) return
    await handle(row.about, provider!)
    await db.from('payment_events').where('id', eventId).update({ processed_at: new Date() })
  },
})

/** What is not ours is left alone: the account may be used for other things too. */
async function handle(about: PaymentEvent['about'], provider: PaymentProvider) {
  if (about.kind === 'transfer') return syncTransfer(about, provider)
  if (about.kind === 'account') {
    const account = await PayoutAccount.query()
      .where({ provider: provider.name, test: provider.test, account_id: about.accountId })
      .first()
    return account ? refreshAccount(account, provider) : undefined
  }

  const { reference, sessionId, paymentId } = about
  const payment = await InvoicePayment.query()
    .where({ provider: provider.name, test: provider.test })
    .where((q) => {
      if (reference) q.orWhere('reference', reference)
      if (sessionId) q.orWhere('session_id', sessionId)
      if (paymentId) q.orWhere('provider_payment_id', paymentId)
      if (!reference && !sessionId && !paymentId) q.whereRaw('false')
    })
    .first()
  if (!payment) return
  if (!payment.sessionId && sessionId) {
    // The event was quicker than the answer to our own call.
    payment.sessionId = sessionId
    await InvoicePayment.query()
      .where('id', payment.id)
      .whereNull('session_id')
      .update({ session_id: sessionId })
  }
  await syncPayment(payment, provider)
}

/** For the scheduler: events whose job has given up, and those nobody needs any more. */
export async function tidyEvents(now = DateTime.now()) {
  const waiting = await db
    .from('payment_events')
    .whereNull('processed_at')
    .where('received_at', '<', now.minus({ hours: 6 }).toJSDate())
    .where('received_at', '>', now.minus({ days: 30 }).toJSDate())
    .orderBy('id')
    .limit(100)
    .select('id')
  for (const row of waiting) await queueEvent(row.id)
  await db
    .from('payment_events')
    .where('received_at', '<', now.minus({ days: KEEP_DAYS }).toJSDate())
    .delete()
}
