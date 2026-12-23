import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Invoice from '#models/invoice'
import InvoicePayment from '#models/invoice_payment'
import PaymentReversal from '#models/payment_reversal'
import Payout from '#models/payout'
import type User from '#models/user'
import { change, received, receivedUnmatched, reversed } from '#domain/ledger'
import { UNDER_WAY, moneyState, nextPaymentStatus } from '#domain/invoices'
import { WorkRefused } from '#services/engagement_service'
import { absoluteUrl } from '#services/links'
import { post } from '#services/payments/ledger'
import { payoutReadiness } from '#services/payments/payout_accounts'
import { createPayout, queuePayout } from '#services/payments/payout_queue'
import {
  PaymentProviderError,
  type PaymentProvider,
  type PaymentState,
  type Reversal,
} from '#services/payments/provider'
import { paymentProvider } from '#services/payments/registry'
import { hold, tellAbout } from '#services/payments/tell'

/**
 * Money that comes in. What the provider says when it is asked is the truth;
 * a click, a page somebody comes back to and even an event are only reasons
 * to ask. Everything that changes a payment locks the invoice first.
 */

/** After this a page to pay on is closed by the provider, and a key forgotten. */
const PAGE_HOURS = 25

/**
 * Everything that changes an invoice starts here. The contractor comes first:
 * the deletion of an account locks the person before their invoices, and a mail
 * or a credit note points to the person.
 */
export async function lockInvoice(id: number, trx: TransactionClientContract) {
  await trx.rawQuery(
    'SELECT 1 FROM users WHERE id = (SELECT contractor_id FROM invoices WHERE id = ?) FOR KEY SHARE',
    [id]
  )
  return Invoice.query({ client: trx }).where('id', id).forUpdate().firstOrFail()
}

function underWay(invoiceId: number, trx?: TransactionClientContract) {
  return InvoicePayment.query(trx ? { client: trx } : undefined)
    .where('invoice_id', invoiceId)
    .whereIn('status', [...UNDER_WAY])
    .first()
}

/* ----------------------------------------------------------------- paying */

/**
 * The provider's page to pay the invoice on. Whoever comes second, of the
 * same company or with a second click, gets the page of the first. Null when
 * there is nothing to do there because the money is on its way.
 */
export async function startPayment(invoiceId: number, actor: User): Promise<string | null> {
  const provider = paymentProvider()
  if (!provider) throw new WorkRefused('This site takes no payments. Pay outside of it.')

  // Twice at most: a page that turns out to be over makes room for a new one.
  for (let round = 0; round < 2; round++) {
    const payment = await openPayment(invoiceId, actor, provider)
    if (!payment.sessionId) return createCheckout(payment, provider)
    const state = await syncPayment(payment, provider)
    if (state?.url) return state.url
    const now = await InvoicePayment.findOrFail(payment.id)
    if (now.status === 'paid' || now.status === 'processing') return null
  }
  throw new PaymentProviderError(`${provider.name}: no usable page to pay on`, true)
}

/** The payment that is under way, or a new one with its key, stored before the provider hears of it. */
async function openPayment(invoiceId: number, actor: User, provider: PaymentProvider) {
  return db.transaction(async (trx) => {
    const invoice = await lockInvoice(invoiceId, trx)
    if (invoice.isCreditNote) throw new WorkRefused('A credit note is not paid.')
    if (invoice.status !== 'open') throw new WorkRefused('This invoice is not open any more.')
    if (invoice.heldAt) throw new WorkRefused(HELD)
    if (invoice.test !== provider.test) {
      throw new WorkRefused(
        invoice.test
          ? 'This is a test invoice from before the site took real payments.'
          : 'This is a real invoice, and the site is set up for test payments only.'
      )
    }
    if (!provider.takes(invoice.currency)) {
      throw new WorkRefused(`This site cannot take payments in ${invoice.currency}.`)
    }
    const { ready } = await payoutReadiness(invoice.contractorId, provider)
    if (!ready) {
      throw new WorkRefused(
        'The contractor cannot be paid through this site yet: their identity or their payout account is not confirmed. Ask them, or pay outside the site.'
      )
    }

    const payment = await underWay(invoice.id, trx)
    if (payment && isOver(payment)) {
      await payment.merge({ status: 'expired' }).save()
    } else if (payment) {
      if (payment.provider !== provider.name) throw new WorkRefused(OTHER_PROVIDER)
      return payment
    }
    return InvoicePayment.create(
      {
        invoiceId: invoice.id,
        startedById: actor.id,
        provider: provider.name,
        test: provider.test,
        reference: randomUUID(),
        status: 'starting',
        amount: invoice.total,
        currency: invoice.currency,
        syncCount: 0,
      },
      { client: trx }
    )
  })
}

const HELD =
  'Something about the money for this invoice is unclear. The people who run this site are looking into it.'
const OTHER_PROVIDER =
  'A payment that was started earlier is still open. It ends by itself within a day.'

/**
 * A payment nobody ever got a page for: the answer was lost. The provider
 * keeps the key for a day, and until then the same request gets the same page.
 */
function isOver(payment: InvoicePayment) {
  return !payment.sessionId && payment.createdAt < DateTime.now().minus({ hours: PAGE_HOURS - 2 })
}

async function createCheckout(payment: InvoicePayment, provider: PaymentProvider) {
  const invoice = await Invoice.findOrFail(payment.invoiceId)
  let checkout
  try {
    // From the stored rows only, so a retry sends exactly the same.
    checkout = await provider.createCheckout({
      reference: payment.reference,
      invoiceNumber: invoice.label,
      amount: payment.amount,
      currency: payment.currency,
      returnUrl: absoluteUrl(`/employer/work/invoices/${invoice.id}/return`),
    })
  } catch (error) {
    if (error instanceof PaymentProviderError && error.nothingHappened) {
      // The next try gets a new key: Stripe repeats some refusals for the old one.
      await InvoicePayment.query()
        .where('id', payment.id)
        .where('status', 'starting')
        .whereNull('session_id')
        .update({ status: 'failed', updated_at: new Date() })
    }
    throw error
  }

  // An event may have been quicker and know more already.
  await InvoicePayment.query()
    .where('id', payment.id)
    .whereNull('session_id')
    .update({ session_id: checkout.sessionId, updated_at: new Date() })
  await InvoicePayment.query()
    .where('id', payment.id)
    .where('status', 'starting')
    .update({ status: 'open', updated_at: new Date() })
  const now = await InvoicePayment.findOrFail(payment.id)
  if (now.status === 'expired' || now.status === 'failed') {
    // Given up in the meantime, because somebody marked the invoice as paid.
    await provider.closeCheckout(checkout.sessionId)
    throw new WorkRefused('This invoice has changed in the meantime. Please look at it again.')
  }
  return now.status === 'open' ? checkout.url : null
}

/**
 * Makes sure that nobody can pay the invoice at the provider any more, before
 * it is settled in another way.
 */
export async function closePayment(invoiceId: number) {
  const payment = await underWay(invoiceId)
  if (!payment) return
  if (!payment.sessionId) {
    // Whoever is waiting for the page right now finds it given up.
    await InvoicePayment.query()
      .where('id', payment.id)
      .where('status', 'starting')
      .whereNull('session_id')
      .update({ status: 'expired', updated_at: new Date() })
    return
  }
  const provider = providerOf(payment)
  if (!provider) throw new WorkRefused(OTHER_PROVIDER)
  if (payment.status === 'open') {
    try {
      await provider.closeCheckout(payment.sessionId)
    } catch (error) {
      if (!(error instanceof PaymentProviderError && error.nothingHappened)) throw error
    }
    await syncPayment(payment, provider)
  }
  if (await underWay(invoiceId)) {
    throw new WorkRefused('Somebody is paying this invoice right now, or the money is on its way.')
  }
}

/** The provider a payment was made with, if it is still the one in use and in the same mode. */
function providerOf(payment: InvoicePayment) {
  const provider = paymentProvider()
  return provider?.name === payment.provider && provider.test === payment.test ? provider : null
}

/* ---------------------------------------------------------- what happened */

const ROUNDS = 5

/**
 * Asks the provider about a payment and writes the answer down. The question
 * takes a while and no lock is held for it; if somebody else has written an
 * answer meanwhile, ours may be the older one, and it is asked again.
 */
export async function syncPayment(
  payment: InvoicePayment,
  provider = providerOf(payment)
): Promise<PaymentState | null> {
  if (!provider || !payment.sessionId) return null
  for (let round = 0; round < ROUNDS; round++) {
    const { syncCount } = await InvoicePayment.findOrFail(payment.id)
    const state = await provider.readPayment(payment.sessionId)
    if (await record(payment.id, state, syncCount)) return state
  }
  throw new Error('the payment changed again and again while it was read')
}

/** False when the payment has changed since `syncCount` was read. */
async function record(id: number, state: PaymentState, syncCount: number) {
  return db.transaction(async (trx) => {
    const { invoiceId } = await InvoicePayment.findOrFail(id, { client: trx })
    const invoice = await lockInvoice(invoiceId, trx)
    const payment = await InvoicePayment.query({ client: trx })
      .where('id', id)
      .forUpdate()
      .firstOrFail()
    if (payment.syncCount !== syncCount) return false

    const before = payment.status
    const next = nextPaymentStatus(before, state.status)
    payment.syncCount += 1
    payment.providerPaymentId = state.paymentId ?? payment.providerPaymentId
    payment.sourceId = state.sourceId ?? payment.sourceId
    if (next === 'paid' && before !== 'paid') {
      await arrived(invoice, payment, state, trx)
    } else {
      payment.status = next
      await payment.save()
      if (before === 'processing' && next === 'failed') {
        await tellAbout(invoice, 'payment_failed', trx)
      }
    }
    if (payment.status === 'paid') await takenBack(invoice, payment, state.reversals, trx)
    return true
  })
}

/** Settles the invoice only if that is still open and the sum is right to the cent. */
async function arrived(
  invoice: Invoice,
  payment: InvoicePayment,
  state: PaymentState,
  trx: TransactionClientContract
) {
  const exact = state.amount === invoice.total && state.currency === invoice.currency
  payment.merge({
    status: 'paid',
    received: state.amount,
    receivedCurrency: state.currency,
    matched: exact && invoice.status === 'open' && !invoice.heldAt,
  })
  await payment.save()
  await post(trx, {
    kind: 'received',
    of: payment.id,
    invoice,
    currency: state.currency,
    postings: payment.matched ? received(state.amount) : receivedUnmatched(state.amount),
  })
  if (!payment.matched) return hold(invoice, exact ? 'second' : 'amount', trx)

  await invoice.merge({ status: 'paid', paidAt: DateTime.now(), paidHow: 'provider' }).save()
  // Money that comes back at once is told of below, and holds the payout.
  await createPayout(invoice, payment, trx)
}

/**
 * Refunds and disputes. They are written down and stop the payout; an admin
 * decides what follows, because the contractor may have the money already.
 */
async function takenBack(
  invoice: Invoice,
  payment: InvoicePayment,
  reversals: Reversal[],
  trx: TransactionClientContract
) {
  for (const reversal of reversals) {
    const { id, kind, state, amount, undecided } = reversal
    const row = await PaymentReversal.query({ client: trx })
      .where('payment_id', payment.id)
      .where('provider_reversal_id', id)
      .first()
    if (row && row.state === state && row.amount === amount && row.undecided === undecided) continue

    const matched = payment.matched!
    const step = change(
      row ? reversed(row.state, row.amount, matched) : {},
      reversed(state, amount, matched)
    )
    const saved = await (row ?? new PaymentReversal())
      .useTransaction(trx)
      .merge({ paymentId: payment.id, providerReversalId: id, kind, state, amount, undecided })
      .save()
    await post(trx, {
      kind: 'reversal',
      of: `${saved.id}:${payment.syncCount}`,
      invoice,
      currency: payment.receivedCurrency!,
      postings: step,
    })
    // A refund that failed before we heard of it is no news.
    if (row || state !== 'none' || undecided) await hold(invoice, kind, trx)
  }

  const money = await stateOfMoney(invoice, trx)
  if (money === 'gone' && invoice.paidHow === 'provider') {
    await invoice.merge({ status: 'open', paidAt: null, paidHow: null }).save()
  } else if (money === 'complete' && invoice.status === 'open') {
    // A refund can fail days later, and then the money is here again.
    await invoice.merge({ status: 'paid', paidAt: DateTime.now(), paidHow: 'provider' }).save()
  }
}

/** See moneyState: whether the money for the invoice is there, gone, or unclear. */
export async function stateOfMoney(invoice: Invoice, trx?: TransactionClientContract) {
  const payments = await InvoicePayment.query(trx ? { client: trx } : undefined)
    .where('invoice_id', invoice.id)
    .where('status', 'paid')
    .preload('reversals')
  return moneyState(
    invoice.total,
    payments.map(({ matched, received: amount, reversals }) => ({
      matched: matched!,
      amount: amount!,
      reversals,
    }))
  )
}

/* ------------------------------------------------------------ what admins do */

/**
 * Why an invoice cannot be released yet, or null. Shown to admins next to the
 * button.
 */
export async function releaseProblem(invoice: Invoice, trx?: TransactionClientContract) {
  const money = await stateOfMoney(invoice, trx)
  if (money === 'unclear') {
    return 'The money is neither all there nor all back with the company. Settle that at the provider first: wait for the dispute, refund what is left or what came twice.'
  }
  const payout = await Payout.query(trx ? { client: trx } : undefined)
    .where('invoice_id', invoice.id)
    .whereNotIn('status', ['reversed', 'cancelled'])
    .first()
  if (money === 'gone' && payout && payout.status !== 'waiting' && payout.status !== 'failed') {
    return 'The contractor has the money, or may have it, and the company has it back. Take the transfer back at the provider first, or leave the invoice like this.'
  }
  return null
}

/**
 * An admin has sorted it out. With the money there the payout goes on; with
 * the money back at the company the invoice is open again, to be paid or
 * credited.
 */
export async function release(invoiceId: number) {
  await db.transaction(async (trx) => {
    const invoice = await lockInvoice(invoiceId, trx)
    if (!invoice.heldAt) return
    const problem = await releaseProblem(invoice, trx)
    if (problem) throw new WorkRefused(problem)

    invoice.heldAt = null
    const payout = await Payout.query({ client: trx })
      .where('invoice_id', invoice.id)
      .whereNotIn('status', ['reversed', 'cancelled'])
      .first()
    const settling = await InvoicePayment.query({ client: trx })
      .where('invoice_id', invoice.id)
      .where('matched', true)
      .orderBy('id', 'desc')
      .preload('reversals')
      .first()
    if ((await stateOfMoney(invoice, trx)) === 'gone') {
      await payout?.merge({ status: 'cancelled', problem: null }).save()
    } else if (settling && invoice.status !== 'credited') {
      if (payout?.status === 'waiting') {
        await queuePayout(payout.id, trx)
      } else if (!payout) {
        await createPayout(invoice, settling, trx)
      }
    }
    await invoice.save()
  })
}

/* --------------------------------------------------------------- scheduler */

/**
 * Asks about payments no event has settled: a lost webhook must not leave an
 * invoice unpaid. Returns how many were asked about.
 */
export async function syncUnsettled(now = DateTime.now()) {
  const provider = paymentProvider()
  if (!provider) return 0
  await InvoicePayment.query()
    .where('status', 'starting')
    .whereNull('session_id')
    .where('created_at', '<', now.minus({ hours: PAGE_HOURS }).toJSDate())
    .update({ status: 'expired', updated_at: now.toJSDate() })
  const payments = await InvoicePayment.query()
    .where({ provider: provider.name, test: provider.test })
    .whereIn('status', [...UNDER_WAY])
    .whereNotNull('session_id')
    .where('updated_at', '<', now.minus({ minutes: 30 }).toJSDate())
    .orderBy('updated_at', 'asc')
    .limit(25)
  for (const payment of payments) {
    try {
      await syncPayment(payment, provider)
    } catch (error) {
      logger.warn({ err: error, payment: payment.id }, 'could not ask the payment provider')
    }
  }
  return payments.length
}
