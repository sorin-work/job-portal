import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Invoice from '#models/invoice'
import InvoicePayment from '#models/invoice_payment'
import Payout from '#models/payout'
import { opposite, paidOut } from '#domain/ledger'
import type { PayoutProblem } from '#domain/invoices'
import { WorkRefused } from '#services/engagement_service'
import { post } from '#services/payments/ledger'
import { lockInvoice, syncPayment } from '#services/payments/payment_service'
import { payoutReadiness, type Readiness } from '#services/payments/payout_accounts'
import { queuePayout } from '#services/payments/payout_queue'
import {
  PaymentProviderError,
  type PaymentProvider,
  type TransferState,
} from '#services/payments/provider'
import { paymentProvider } from '#services/payments/registry'
import { hold, tellAbout, tellAdmins } from '#services/payments/tell'

/**
 * Money that goes out. `waiting`, `failed` and `cancelled` say for certain
 * that nothing was sent. From the moment the provider is asked a payout is
 * `sending`, and it stays that until we know: before asking a second time, the
 * transfer is looked for.
 */

/** The job of a payout. Does the next thing there is to do, and may run any number of times. */
export async function sendPayout(id: number) {
  const payout = await Payout.find(id)
  const provider = paymentProvider()
  if (!payout || !provider || !['waiting', 'sending'].includes(payout.status)) return
  const payment = await InvoicePayment.findOrFail(payout.paymentId)
  // Another provider, or test instead of real money: it waits for the right one.
  if (payment.provider !== provider.name || payment.test !== provider.test) return

  if (payout.status === 'sending') {
    const transfer = await provider.findTransfer({
      reference: payout.reference,
      paymentReference: payment.reference,
    })
    if (transfer) return recordTransfer(payout.id, transfer)
    await Payout.query()
      .where({ id, status: 'sending', reference: payout.reference })
      .update({ status: 'waiting', updated_at: new Date() })
  }

  // A refund we have not heard of yet has to stop the payout as well.
  await syncPayment(payment, provider)
  const { contractorId } = await Invoice.findOrFail(payout.invoiceId)
  const ready = await prepare(payout.id, await payoutReadiness(contractorId, provider))
  if (!ready) return

  let transfer
  try {
    transfer = await provider.createTransfer({
      reference: ready.payout.reference,
      amount: ready.payout.amount,
      currency: ready.payout.currency,
      accountId: ready.payout.accountId!,
      sourceId: ready.payment.sourceId!,
      invoiceNumber: ready.invoice.label,
    })
  } catch (error) {
    if (error instanceof PaymentProviderError && error.nothingHappened) {
      return refused(payout.id, ready.payout.reference)
    }
    throw error
  }
  await recordTransfer(payout.id, transfer)
}

/** Writes down that the provider is about to be asked, or why it is not. */
async function prepare(id: number, readiness: Readiness) {
  return db.transaction(async (trx) => {
    const { invoice, payout } = await lockPayout(id, trx)
    if (payout.status !== 'waiting') return null
    const payment = await InvoicePayment.findOrFail(payout.paymentId, { client: trx })
    const problem: PayoutProblem | null =
      invoice.heldAt || invoice.status !== 'paid'
        ? 'hold'
        : invoice.contractorId === null
          ? 'gone'
          : !readiness.identity
            ? 'identity'
            : readiness.account !== 'ready'
              ? 'account'
              : null
    if (problem) {
      // Said once, not at every try.
      const isNews = payout.problem !== problem
      await payout.merge({ problem }).save()
      if (isNews && (problem === 'identity' || problem === 'account')) {
        await tellAbout(invoice, 'payout_waiting', trx)
      }
      return null
    }
    await payout.merge({ status: 'sending', problem: null, accountId: readiness.accountId }).save()
    return { invoice, payout, payment }
  })
}

/** Always the invoice first, like everywhere. */
async function lockPayout(id: number, trx: TransactionClientContract) {
  const { invoiceId } = await Payout.findOrFail(id, { client: trx })
  const invoice = await lockInvoice(invoiceId, trx)
  const payout = await Payout.query({ client: trx }).where('id', id).forUpdate().firstOrFail()
  return { invoice, payout }
}

/** The provider will not do it, and said so: an admin has to see why. */
async function refused(id: number, reference: string) {
  await db.transaction(async (trx) => {
    const { invoice, payout } = await lockPayout(id, trx)
    if (payout.status !== 'sending' || payout.reference !== reference) return
    await payout.merge({ status: 'failed' }).save()
    await tellAdmins(invoice, 'payout_failed', trx)
  })
}

/** For the button of an admin. Nothing was sent, so this may use a new key. */
export async function retryPayout(id: number) {
  await db.transaction(async (trx) => {
    const { invoice, payout } = await lockPayout(id, trx)
    if (payout.status !== 'failed') throw new WorkRefused('There is nothing to try again.')
    if (invoice.heldAt) throw new WorkRefused('Release the invoice first.')
    await payout.merge({ status: 'waiting', reference: randomUUID() }).save()
    await queuePayout(payout.id, trx)
  })
}

/**
 * Writes down what the provider says about a transfer. An event about it
 * can come before the answer to our own call; whoever is second changes nothing.
 */
export async function recordTransfer(id: number, transfer: TransferState) {
  await db.transaction(async (trx) => {
    const { invoice, payout } = await lockPayout(id, trx)
    const known = payout.transferId !== null
    if (known && payout.transferId !== transfer.transferId) {
      // Two transfers for one payout can only be made by hand at the provider.
      return hold(invoice, 'payout_mismatch', trx)
    }
    if (transfer.amount !== payout.amount || transfer.currency !== payout.currency) {
      if (payout.status === 'review') return
      await payout.merge({ status: 'review' }).save()
      return hold(invoice, 'payout_mismatch', trx)
    }

    if (!known) {
      payout.merge({ status: 'sent', problem: null, transferId: transfer.transferId })
      payout.sentAt = DateTime.now()
      await payout.save()
      await post(trx, {
        kind: 'payout',
        of: payout.id,
        invoice,
        currency: payout.currency,
        postings: paidOut(payout.amount),
      })
      await tellAbout(invoice, 'payout_sent', trx)
    }

    // What was taken back is never given again, so a smaller sum is an older answer.
    const more = transfer.reversed - payout.reversed
    if (more <= 0) return
    payout.reversed = transfer.reversed
    if (payout.reversed === payout.amount) payout.status = 'reversed'
    await payout.save()
    await post(trx, {
      kind: 'payout_reversed',
      of: `${payout.id}:${transfer.reversed}`,
      invoice,
      currency: payout.currency,
      postings: opposite(paidOut(more)),
    })
    await hold(invoice, 'payout_reversed', trx)
  })
}

/** An event about a transfer: asks what it is now. */
export async function syncTransfer(
  about: { reference: string | null; transferId: string },
  provider: PaymentProvider
) {
  const payout = await Payout.query()
    .where((q) =>
      q
        .where('transfer_id', about.transferId)
        .if(about.reference, (or) => or.orWhere('reference', about.reference!))
    )
    .whereHas('payment', (q) => q.where({ provider: provider.name, test: provider.test }))
    .first()
  if (payout) await recordTransfer(payout.id, await provider.readTransfer(about.transferId))
}

/**
 * For the scheduler: payouts whose job gave up, and those that wait for a
 * check or an account that may be done by now.
 */
export async function queueStalledPayouts(now = DateTime.now()) {
  const provider = paymentProvider()
  if (!provider) return 0
  const payouts = await Payout.query()
    .whereIn('status', ['waiting', 'sending'])
    .where('updated_at', '<', now.minus({ minutes: 30 }).toJSDate())
    .whereHas('invoice', (q) => q.whereNull('held_at').where('status', 'paid'))
    .preload('invoice')
    .orderBy('updated_at', 'asc')
    .limit(100)
  let queued = 0
  for (const payout of payouts) {
    // Goes to the end of the line, so that the others get their turn.
    await Payout.query().where('id', payout.id).update({ updated_at: now.toJSDate() })
    if (payout.status === 'waiting' && payout.problem !== null) {
      const { ready } = await payoutReadiness(payout.invoice.contractorId, provider)
      if (!ready) continue
    }
    if (await queuePayout(payout.id)) queued += 1
  }
  return queued
}
