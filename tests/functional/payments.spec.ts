import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import env from '#start/env'
import Payout from '#models/payout'
import PayoutAccount from '#models/payout_account'
import InvoiceUpdateNotification from '#mails/invoice_update_notification'
import MoneyProblemNotification from '#mails/money_problem_notification'
import type { ReversalState } from '#domain/ledger'
import { DeletionRefused, deleteAccount } from '#services/account_deletion'
import { creditInvoice, markPaidOutside } from '#services/invoice_service'
import { receivePaymentWebhook } from '#services/payments/events'
import type MockPayments from '#services/payments/mock'
import {
  release,
  releaseProblem,
  startPayment,
  syncPayment,
  syncUnsettled,
} from '#services/payments/payment_service'
import { payoutReadiness } from '#services/payments/payout_accounts'
import { queueStalledPayouts, retryPayout, sendPayout } from '#services/payments/payout_service'
import { PaymentProviderError } from '#services/payments/provider'
import { swapPaymentProvider } from '#services/payments/registry'
import { createUser, drainJobs } from '#tests/helpers'
import {
  checkoutOf,
  freshInvoice,
  invoiced,
  ledgerOf,
  its,
  ledgerProblems,
  plain,
  payable,
  paymentsOf,
  payoutsOf,
  press,
  settle,
  useMockPayments,
  verify,
} from '#tests/payment_helpers'

const idOf = (url: string) => url.split('/').at(-1)!
const lost = () => new PaymentProviderError('mock: no answer', false)
const no = () => new PaymentProviderError('mock: refused', true)

let mock: MockPayments

/** An invoice over €680.00 and a fee of €17.00, and a contractor who can be paid. */
async function ready() {
  const set = await invoiced()
  await payable(set.contractor, mock)
  return set
}

/** Paid, and the contractor has the money. */
async function paidOut() {
  const set = await ready()
  const url = await checkoutOf(set.invoice, set.owner)
  await press(mock, url, 'pay')
  return { ...set, url }
}

/** Runs `instead` for the next call of a method of the mock. */
function once(name: keyof MockPayments, instead: (real: () => Promise<any>) => unknown) {
  const real = mock[name] as any
  ;(mock as any)[name] = async (...args: any[]) => {
    delete (mock as any)[name]
    return instead(() => real.apply(mock, args))
  }
}

/** Changes what the mock remembers, as if it had happened at the provider. */
async function remember(id: string, changes: object) {
  await db.rawQuery('UPDATE payment_mock_objects SET state = state || ?::jsonb WHERE id = ?', [
    JSON.stringify(changes),
    id,
  ])
}

const reversal = (state: ReversalState, amount: number, undecided = false) => ({
  id: 're_1',
  kind: 'refund',
  state,
  amount,
  undecided,
})

function setup(group: any) {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    const used = useMockPayments(250)
    mock = used.mock
    mail.fake()
    return () => {
      mail.restore()
      used.restore()
    }
  })
}

test.group('Payments', (group) => {
  setup(group)

  test('from the click to the money at the contractor', async ({ assert }) => {
    const { mails } = mail.fake()
    const { invoice, owner } = await ready()
    assert.isTrue(invoice.test)
    assert.match(invoice.label, /^TEST-C/)
    const url = await checkoutOf(invoice, owner)
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')

    await press(mock, url, 'pay')
    assert.deepInclude(await plain(freshInvoice(invoice)), {
      status: 'paid',
      paidHow: 'provider',
    })
    const [payout] = await payoutsOf(invoice)
    assert.deepInclude(payout.serialize(), { status: 'sent', amount: 68_000, problem: null })
    assert.deepEqual(await ledgerOf(invoice), { provider: 1700, platform_fee: -1700 })
    assert.isEmpty(await ledgerProblems())
    mails.assertQueued(InvoiceUpdateNotification, (message) =>
      message.subject.startsWith('Your money for invoice')
    )
  })

  test('two people of the company get the same page', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const first = await checkoutOf(invoice, owner)
    const second = await checkoutOf(invoice, await createUser({ role: 'employer' }))
    assert.equal(first, second)
    assert.lengthOf(await paymentsOf(invoice), 1)
    // The database would refuse a second one as well.
    await assert.rejects(() =>
      db.transaction((trx) =>
        trx.rawQuery(
          `INSERT INTO invoice_payments (invoice_id, provider, test, reference, status, amount, currency, created_at)
           VALUES (?, 'mock', true, gen_random_uuid(), 'open', 1, 'EUR', now())`,
          [invoice.id]
        )
      )
    )
  })

  test('only when the contractor can be paid', async ({ assert }) => {
    const { invoice, owner, contractor } = await invoiced()
    await assert.rejects(() => startPayment(invoice.id, owner), /cannot be paid through this site/)
    await verify(contractor)
    await assert.rejects(() => startPayment(invoice.id, owner), /cannot be paid through this site/)
    assert.isEmpty(await paymentsOf(invoice))
  })

  test('an answer that was lost: the same key, also after a crash', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const keys: string[] = []
    const real = mock.createCheckout.bind(mock)
    let answers = 0
    mock.createCheckout = async (options) => {
      keys.push(JSON.stringify(options))
      const made = await real(options)
      answers += 1
      if (answers < 3) throw lost()
      return made
    }
    await assert.rejects(() => startPayment(invoice.id, owner), /no answer/)
    await assert.rejects(() => startPayment(invoice.id, owner), /no answer/)
    assert.isOk(await startPayment(invoice.id, owner))
    assert.lengthOf(new Set(keys), 1)
    assert.lengthOf(await paymentsOf(invoice), 1)
  })

  test('a refusal: the next try has a key of its own', async ({ assert }) => {
    const { invoice, owner } = await ready()
    once('createCheckout', () => {
      throw no()
    })
    await assert.rejects(() => startPayment(invoice.id, owner), /refused/)
    assert.isOk(await startPayment(invoice.id, owner))
    const [first, second] = await paymentsOf(invoice)
    assert.deepEqual([first.status, second.status], ['failed', 'open'])
    assert.notEqual(first.reference, second.reference)
  })

  test('an event that comes before the answer to our own call', async ({ assert }) => {
    const { invoice, owner } = await ready()
    once('createCheckout', async (real) => {
      const made = await real()
      await press(mock, made.url, 'pay')
      return made
    })
    // Nothing left to do on the page.
    assert.isNull(await startPayment(invoice.id, owner))
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
    assert.lengthOf(await payoutsOf(invoice), 1)
    assert.isEmpty(await ledgerProblems())
  })

  test('the same event twice, and all of them again', async ({ assert }) => {
    const { invoice, url } = await paidOut()
    const before = await ledgerOf(invoice)
    const about = {
      kind: 'payment' as const,
      reference: null,
      sessionId: idOf(url),
      paymentId: null,
    }
    for (const id of ['evt_1', 'evt_1', 'evt_2']) {
      const event = mock.webhook(about, id)
      await receivePaymentWebhook(mock, event.body, event.headers)
      await settle()
    }
    assert.lengthOf(await db.from('payment_events').where('event_id', 'evt_1'), 1)
    assert.deepEqual(await ledgerOf(invoice), before)
    assert.lengthOf(await payoutsOf(invoice), 1)
    assert.isEmpty(await ledgerProblems())
  })

  test('an event stays until it is worked off', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    mock.readPayment = async () => {
      throw lost()
    }
    await press(mock, url, 'pay')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    assert.lengthOf(await db.from('payment_events').whereNull('processed_at'), 1)
    delete (mock as any).readPayment
    await drainJobs(DateTime.now().plus({ minutes: 2 }))
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
    assert.isEmpty(await db.from('payment_events').whereNull('processed_at'))
  })

  test('an older answer that arrives late changes nothing', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    const [payment] = await paymentsOf(invoice)
    once('readPayment', async (real) => {
      const old = await real()
      await press(mock, url, 'pay')
      return old
    })
    const state = await syncPayment(payment)
    assert.equal(state?.status, 'paid')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
    assert.isEmpty(await ledgerProblems())
  })

  test('a bank debit that arrives days later', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    await press(mock, url, 'pay_slowly')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    assert.isEmpty(await payoutsOf(invoice))
    assert.isNull(await startPayment(invoice.id, owner))
    await assert.rejects(() => markPaidOutside(invoice, owner), /on its way/)

    await press(mock, url, 'settle')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
    const [payout] = await payoutsOf(invoice)
    assert.equal(payout.status, 'sent')
  })

  test('a bank debit that fails days later', async ({ assert }) => {
    const { mails } = mail.fake()
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    await press(mock, url, 'pay_slowly')
    await press(mock, url, 'bounce')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    assert.isEmpty(await payoutsOf(invoice))
    mails.assertQueued(InvoiceUpdateNotification, ({ subject }) => subject.includes('has failed'))
    // And the company can pay again.
    await press(mock, await checkoutOf(invoice, owner), 'pay')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
    assert.isEmpty(await ledgerProblems())
  })

  test('a page that has expired makes room for a new one', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const first = await checkoutOf(invoice, owner)
    await mock.act(idOf(first), 'expire')
    const second = await checkoutOf(invoice, owner)
    assert.notEqual(first, second)
  })

  test('a wrong sum settles nothing and pays nobody', async ({ assert }) => {
    const { mails } = mail.fake()
    await createUser({ role: 'admin' })
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    await remember(idOf(url), { amount: 69_000 })
    await press(mock, url, 'pay')
    const now = await freshInvoice(invoice)
    assert.equal(now.status, 'open')
    assert.isNotNull(now.heldAt)
    assert.isEmpty(await payoutsOf(invoice))
    assert.deepInclude(await ledgerOf(invoice), { unmatched: -69_000, provider: 69_000 })
    assert.isEmpty(await ledgerProblems())
    mails.assertQueued(MoneyProblemNotification)
    await assert.rejects(() => startPayment(invoice.id, owner), /unclear/)
    await assert.rejects(() => release(invoice.id), /neither all there/)

    // Refunded at the provider, the invoice goes on.
    await press(mock, url, 'refund')
    await release(invoice.id)
    await press(mock, await checkoutOf(invoice, owner), 'pay')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
    assert.deepEqual(await ledgerOf(invoice), { provider: 1700, platform_fee: -1700 })
    assert.isEmpty(await ledgerProblems())
  })

  test('another currency is a wrong sum too', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    await remember(idOf(url), { currency: 'USD' })
    await press(mock, url, 'pay')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    assert.isEmpty(await payoutsOf(invoice))
    assert.isEmpty(await ledgerProblems())
  })

  test('money for an invoice that was settled in the meantime', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    await markPaidOutside(invoice, owner)
    const [payment] = await paymentsOf(invoice)
    assert.equal(payment.status, 'expired')
    // The provider had closed the page; should money come all the same, it is seen.
    await press(mock, url, 'pay')
    const now = await freshInvoice(invoice)
    assert.equal(now.paidHow, 'outside')
    assert.isNotNull(now.heldAt)
    assert.isEmpty(await payoutsOf(invoice))
    assert.isEmpty(await ledgerProblems())
  })

  test('giving up while somebody waits for the page', async ({ assert }) => {
    const { invoice, owner } = await ready()
    once('createCheckout', async (real) => {
      const made = await real()
      await markPaidOutside(invoice, owner)
      return made
    })
    await assert.rejects(() => startPayment(invoice.id, owner), /changed in the meantime/)
    const [payment] = await paymentsOf(invoice)
    assert.equal(await its(mock.readPayment(payment.sessionId!), 'status'), 'expired')
    assert.equal(await its(freshInvoice(invoice), 'paidHow'), 'outside')
  })

  test('nothing is lost when no event comes', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    await mock.act(idOf(url), 'pay')
    assert.equal(await syncUnsettled(), 0)
    assert.equal(await syncUnsettled(DateTime.now().plus({ hours: 1 })), 1)
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
  })

  test('test invoices and real money never meet', async ({ assert }) => {
    const { invoice, owner } = await ready()
    ;(mock as any).test = false
    await assert.rejects(() => startPayment(invoice.id, owner), /test invoice/)
    assert.isEmpty(await paymentsOf(invoice))
    ;(mock as any).test = true
    const url = await checkoutOf(invoice, owner)
    ;(mock as any).test = false
    // An event about a payment of the other mode is nobody's.
    await press(mock, url, 'pay')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    ;(mock as any).test = true
  })
})

test.group('Payments: refunds and disputes', (group) => {
  setup(group)

  test('a refund after the payout is written down, and an admin is told', async ({ assert }) => {
    const { mails } = mail.fake()
    await createUser({ role: 'admin' })
    const { invoice, url, owner } = await paidOut()
    await press(mock, url, 'refund')
    const now = await freshInvoice(invoice)
    assert.equal(now.status, 'open')
    assert.isNotNull(now.heldAt)
    // The company owes it again, and the provider's account is short of the contractor's share.
    assert.deepEqual(await ledgerOf(invoice), {
      company_owes: 69_700,
      provider: -68_000,
      platform_fee: -1700,
    })
    assert.isEmpty(await ledgerProblems())
    mails.assertQueued(MoneyProblemNotification)
    await assert.rejects(() => release(invoice.id), /has the money/)
    await assert.rejects(() => creditInvoice(now, owner, 'Refunded'), /unclear/)

    // The admin takes the transfer back at the provider.
    const [payout] = await payoutsOf(invoice)
    await remember(payout.transferId!, { reversed: 68_000 })
    const event = mock.webhook({
      kind: 'transfer',
      reference: null,
      transferId: payout.transferId!,
    })
    await receivePaymentWebhook(mock, event.body, event.headers)
    await settle()
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'reversed')
    await release(invoice.id)
    await creditInvoice(await freshInvoice(invoice), owner, 'Refunded')
    assert.deepEqual(await ledgerOf(invoice), {})
    assert.isEmpty(await ledgerProblems())
  })

  test('a refund before the payout stops it', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    // The refund happens, and the event for it has not come yet.
    const payment = await mock.act(idOf(url), 'pay')
    await receivePaymentWebhook(mock, payment.body, payment.headers)
    once('readPayment', async (real) => {
      const state = await real()
      await mock.act(idOf(url), 'refund')
      return state
    })
    await settle()
    const [payout] = await payoutsOf(invoice)
    assert.deepInclude(payout.serialize(), { status: 'waiting', problem: 'hold' })
    assert.deepInclude(await ledgerOf(invoice), { company_owes: 69_700 })

    await release(invoice.id)
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'cancelled')
    assert.isEmpty(await ledgerProblems())
  })

  test('a dispute that is won gives the money back to the invoice', async ({ assert }) => {
    const { invoice, url } = await paidOut()
    await press(mock, url, 'dispute')
    assert.deepInclude(await ledgerOf(invoice), { disputed: 69_700, provider: -68_000 })
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
    await assert.rejects(() => release(invoice.id), /neither all there/)
    await press(mock, url, 'win')
    assert.deepEqual(await ledgerOf(invoice), { provider: 1700, platform_fee: -1700 })
    await release(invoice.id)
    assert.isNull(await its(freshInvoice(invoice), 'heldAt'))
    assert.lengthOf(await payoutsOf(invoice), 1)
    assert.isEmpty(await ledgerProblems())
  })

  test('a dispute that is lost leaves the invoice open', async ({ assert }) => {
    const { invoice, url } = await paidOut()
    await press(mock, url, 'dispute')
    await press(mock, url, 'lose')
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    assert.deepInclude(await ledgerOf(invoice), { company_owes: 69_700 })
    assert.isEmpty(await ledgerProblems())
  })

  test('a part of the money back is for an admin to sort out', async ({ assert }) => {
    const { invoice, url } = await paidOut()
    await remember(idOf(url), { reversals: [reversal('gone', 9700)] })
    const [payment] = await paymentsOf(invoice)
    await syncPayment(payment)
    const now = await freshInvoice(invoice)
    assert.equal(now.status, 'paid')
    assert.match((await releaseProblem(now))!, /neither all there/)

    // The refund fails days later: the money is here again.
    await remember(idOf(url), { reversals: [reversal('none', 9700)] })
    await syncPayment(payment)
    await release(invoice.id)
    assert.deepEqual(await ledgerOf(invoice), { provider: 1700, platform_fee: -1700 })
    assert.isEmpty(await ledgerProblems())
  })
})

test.group('Payouts', (group) => {
  setup(group)

  /** Paid, with the payout still to be sent. */
  async function paidOnly() {
    const set = await ready()
    const url = await checkoutOf(set.invoice, set.owner)
    const event = await mock.act(idOf(url), 'pay')
    await receivePaymentWebhook(mock, event.body, event.headers)
    const [payment] = await paymentsOf(set.invoice)
    await syncPayment(payment)
    const [payout] = await payoutsOf(set.invoice)
    return { ...set, payout }
  }

  test('a transfer whose answer was lost is found, not sent again', async ({ assert }) => {
    const { payout, invoice } = await paidOnly()
    once('createTransfer', async (real) => {
      await real()
      throw lost()
    })
    await assert.rejects(() => sendPayout(payout.id), /no answer/)
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'sending')
    once('createTransfer', () => assert.fail('sent twice'))
    await sendPayout(payout.id)
    delete (mock as any).createTransfer
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'sent')
    assert.lengthOf(await db.from('payment_mock_objects').where('kind', 'transfer'), 1)
    assert.isEmpty(await ledgerProblems())
    assert.deepEqual(await ledgerOf(invoice), { provider: 1700, platform_fee: -1700 })
  })

  test('one that never got there is sent with the same key', async ({ assert }) => {
    const { payout } = await paidOnly()
    once('createTransfer', () => {
      throw lost()
    })
    await assert.rejects(() => sendPayout(payout.id), /no answer/)
    await sendPayout(payout.id)
    const now = await Payout.findOrFail(payout.id)
    assert.equal(now.status, 'sent')
    assert.equal(now.reference, payout.reference)
  })

  test('the event about it comes before the answer', async ({ assert }) => {
    const { payout, invoice } = await paidOnly()
    once('createTransfer', async (real) => {
      const made = await real()
      const event = mock.webhook({
        kind: 'transfer',
        reference: payout.reference,
        transferId: made.transferId,
      })
      await receivePaymentWebhook(mock, event.body, event.headers)
      await settle()
      return made
    })
    await sendPayout(payout.id)
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'sent')
    assert.deepEqual(await ledgerOf(invoice), { provider: 1700, platform_fee: -1700 })
  })

  test('refused by the provider: an admin sends it again', async ({ assert }) => {
    const { mails } = mail.fake()
    await createUser({ role: 'admin' })
    const { payout } = await paidOnly()
    once('createTransfer', () => {
      throw no()
    })
    await sendPayout(payout.id)
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'failed')
    mails.assertQueued(MoneyProblemNotification)
    await sendPayout(payout.id)
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'failed')

    await retryPayout(payout.id)
    await settle()
    const now = await Payout.findOrFail(payout.id)
    assert.equal(now.status, 'sent')
    assert.notEqual(now.reference, payout.reference)
    await assert.rejects(() => retryPayout(payout.id), /nothing to try/)
  })

  test('waits for an identity and an account, and goes on by itself', async ({ assert }) => {
    const { mails } = mail.fake()
    const { payout, contractor } = await paidOnly()
    // Married since: the check was about another name.
    await db.from('identity_verifications').where('user_id', contractor.id).update({
      name_match: 'outdated',
    })
    await PayoutAccount.query().where('user_id', contractor.id).update({ status: 'incomplete' })
    await sendPayout(payout.id)
    await sendPayout(payout.id)
    assert.equal(await its(Payout.findOrFail(payout.id), 'problem'), 'identity')
    // Said once.
    mails.assertQueuedCount(InvoiceUpdateNotification, 2)

    await db.from('identity_verifications').where('user_id', contractor.id).update({
      name_match: 'matches',
    })
    const later = DateTime.now().plus({ hours: 1 })
    assert.equal(await queueStalledPayouts(later), 0)
    const account = await PayoutAccount.findByOrFail('user_id', contractor.id)
    await press(mock, account.accountId!, 'finish')
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'sent')
  })

  test('is never sent by another provider', async ({ assert }) => {
    const { payout } = await paidOnly()
    const undo = swapPaymentProvider(null)
    await sendPayout(payout.id)
    undo()
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'waiting')
  })

  test('another sum at the provider is not believed', async ({ assert }) => {
    const { payout, invoice } = await paidOnly()
    once('createTransfer', async (real) => ({
      ...(await real()),
      amount: 1,
    }))
    await sendPayout(payout.id)
    assert.equal(await its(Payout.findOrFail(payout.id), 'status'), 'review')
    assert.isNotNull(await its(freshInvoice(invoice), 'heldAt'))
    assert.isEmpty(await ledgerProblems())
  })

  test('nobody deletes their account while money is on its way', async ({ assert }) => {
    const { payout, contractor, invoice } = await paidOnly()
    await assert.rejects(() => deleteAccount(contractor), DeletionRefused as any)
    await sendPayout(payout.id)
    await deleteAccount(contractor)
    assert.isNull(await its(freshInvoice(invoice), 'contractorId'))
    assert.isNull(await PayoutAccount.findBy('user_id', contractor.id))
    assert.isEmpty(await ledgerProblems())
  })

  test('a refund after the payout does not keep the account of the contractor', async ({
    assert,
  }) => {
    const { invoice, url, contractor } = await paidOut()
    await press(mock, url, 'refund')
    assert.isNotNull(await its(freshInvoice(invoice), 'heldAt'))
    await deleteAccount(contractor)
    assert.isNull(await its(freshInvoice(invoice), 'contractorId'))
    assert.isEmpty(await ledgerProblems())
  })
})

test.group('Payout accounts', (group) => {
  setup(group)

  test('an account in one country, made once', async ({ client, assert }) => {
    const { contractor } = await invoiced()
    const send = (country: string) =>
      client
        .post('/work/payouts/setup')
        .json({ country })
        .withCsrfToken()
        .loginAs(contractor)
        .redirects(0)
    const first = await send('DE')
    const second = await send('DE')
    assert.match(first.header('location')!, /^\/payments\/mock\/account\/mock_account_/)
    assert.equal(first.header('location'), second.header('location'))
    assert.lengthOf(await PayoutAccount.query().where('user_id', contractor.id), 1)
    assert.deepInclude(await payoutReadiness(contractor.id, mock), {
      account: 'incomplete',
      ready: false,
    })

    const page = first.header('location')!
    const other = await client.get(page).loginAs(await its(invoiced(), 'contractor'))
    other.assertStatus(404)
    await client
      .post(page)
      .json({ action: 'finish' })
      .withCsrfToken()
      .loginAs(contractor)
      .redirects(0)
    await settle()
    assert.equal(await its(payoutReadiness(contractor.id, mock), 'account'), 'ready')
  })

  test('needs a confirmed address', async ({ client, assert }) => {
    const user = await createUser({ verified: false })
    await client
      .post('/work/payouts/setup')
      .json({ country: 'DE' })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    assert.isEmpty(await PayoutAccount.query().where('user_id', user.id))
  })
})

test.group('Payments: over HTTP', (group) => {
  setup(group)

  test('coming back from the provider proves nothing', async ({ client, assert }) => {
    const { invoice, owner } = await ready()
    const pay = await client
      .post(`/employer/work/invoices/${invoice.id}/pay`)
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    assert.match(pay.header('location')!, /^\/payments\/mock\/checkout\//)
    await client.get(`/employer/work/invoices/${invoice.id}/return`).loginAs(owner).redirects(0)
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
  })

  test('a webhook needs its signature, and nothing else', async ({ assert }) => {
    const { invoice, owner } = await ready()
    const url = await checkoutOf(invoice, owner)
    const send = async (body: string, headers: Record<string, string>, name = 'mock') =>
      fetch(`http://${env.get('HOST')}:${env.get('PORT')}/webhooks/payments/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body,
      })
    const event = await mock.act(idOf(url), 'pay')
    assert.equal(await its(send(event.body, {}), 'status'), 400)
    assert.equal(await its(send(event.body + ' ', event.headers), 'status'), 400)
    assert.equal(await its(send(event.body, event.headers, 'stripe'), 'status'), 404)
    assert.isEmpty(await db.from('payment_events').whereNull('processed_at'))

    assert.equal(await its(send(event.body, event.headers), 'status'), 200)
    assert.equal(await its(freshInvoice(invoice), 'status'), 'open')
    await settle()
    assert.equal(await its(freshInvoice(invoice), 'status'), 'paid')
  })

  test('only admins release money', async ({ client, assert }) => {
    const { invoice, url, owner } = await paidOut()
    await press(mock, url, 'dispute')
    await press(mock, url, 'win')
    const post = async (user: typeof owner) =>
      client
        .post(`/admin/money/invoices/${invoice.id}/release`)
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
    const refused = await post(owner)
    refused.assertStatus(404)
    assert.isNotNull(await its(freshInvoice(invoice), 'heldAt'))
    await post(await createUser({ role: 'admin' }))
    assert.isNull(await its(freshInvoice(invoice), 'heldAt'))
  })

  test('every page says what its reader may know, and no more', async ({ client, assert }) => {
    const { invoice, url, owner, contractor } = await paidOut()
    const show = async (path: string, user: typeof owner, component: string) => {
      const page = await client.get(path).loginAs(user).withInertia()
      page.assertStatus(200)
      page.assertInertiaComponent(component)
      return JSON.stringify(page.inertiaProps)
    }
    const account = await db.from('payout_accounts').where('user_id', contractor.id).firstOrFail()
    const base = `/employer/work/invoices`
    const company = [
      await show(base, owner, 'employer/work/invoices'),
      await show(`${base}/${invoice.id}`, owner, 'employer/work/invoice'),
    ]
    for (const props of company) {
      assert.include(props, invoice.label)
      assert.notInclude(props, contractor.email)
      assert.notInclude(props, account.account_id)
    }
    await show('/work/invoices', contractor, 'candidate/work/invoices')
    await show(`/work/invoices/${invoice.id}`, contractor, 'candidate/work/invoice')
    await show(url, owner, 'payments_mock')

    await press(mock, url, 'dispute')
    const admin = await createUser({ role: 'admin' })
    assert.include(await show('/admin/money', admin, 'admin/money'), invoice.label)
  })

  test('the command for a monitor fails when the ledger is wrong', async ({ assert }) => {
    const { invoice } = await paidOut()
    const good = await ace.exec('ledger:check', [])
    assert.equal(good.exitCode, 0)
    await db.from('payouts').where('invoice_id', invoice.id).update({ reversed: 100 })
    const bad = await ace.exec('ledger:check', [])
    assert.equal(bad.exitCode, 1)
  })
})
