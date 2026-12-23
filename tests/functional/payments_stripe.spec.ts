import { test } from '@japa/runner'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import StripePayments, { isLiveKey } from '#services/payments/stripe'
import { PaymentProviderError } from '#services/payments/provider'
import { paymentsFromConfig } from '#services/payments/registry'
import { WebhookRejected } from '#services/identity/provider'
import { sign } from '#services/identity/signature'

/**
 * The adapter against a local server that answers with the payloads of
 * Stripe's documentation. None of this has talked to Stripe itself.
 */
type Seen = { method: string; url: string; headers: IncomingMessage['headers']; body: string }
type Answer = [number, unknown] | 'hang'

const intent = (changes: object = {}) => ({
  id: 'pi_1',
  object: 'payment_intent',
  livemode: false,
  status: 'succeeded',
  amount_received: 205_000,
  currency: 'eur',
  latest_charge: 'ch_1',
  ...changes,
})

const session = (changes: object = {}) => ({
  id: 'cs_test_1',
  object: 'checkout.session',
  livemode: false,
  status: 'open',
  payment_status: 'unpaid',
  amount_total: 205_000,
  currency: 'eur',
  payment_intent: null,
  url: 'https://checkout.stripe.com/c/pay/cs_test_1',
  ...changes,
})

const transfer = (changes: object = {}) => ({
  id: 'tr_1',
  object: 'transfer',
  livemode: false,
  amount: 200_000,
  amount_reversed: 0,
  currency: 'eur',
  metadata: { reference: 'payout-1' },
  ...changes,
})

const account = (status: string, changes: object = {}) => ({
  id: 'acct_1',
  object: 'v2.core.account',
  livemode: false,
  configuration: {
    recipient: {
      capabilities: { stripe_balance: { stripe_transfers: { status, status_details: [] } } },
    },
  },
  ...changes,
})

const list = (...data: object[]) => ({ object: 'list', data, has_more: false })
const failure = (type: string, code?: string) => ({
  error: { type, code, message: 'Jane Doe, 4242 4242' },
})

const options = {
  secretKey: 'sk_test_local',
  webhookSecret: 'whsec_payments',
  accountsWebhookSecret: 'whsec_accounts',
  currencies: ['EUR'],
}

test.group('Stripe payments: calls', (group) => {
  let answers: Answer[] = []
  let seen: Seen[] = []
  let stripe: StripePayments

  group.setup(async () => {
    const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
      let body = ''
      for await (const chunk of request) body += chunk
      seen.push({ method: request.method!, url: request.url!, headers: request.headers, body })
      const answer = answers.shift() ?? [500, {}]
      if (answer === 'hang') return
      response.writeHead(answer[0], { 'content-type': 'application/json' })
      response.end(JSON.stringify(answer[1]))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    stripe = new StripePayments({
      ...options,
      baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      timeoutMs: 300,
    })
    return () => {
      server.closeAllConnections()
      server.close()
    }
  })
  group.each.setup(() => {
    answers = []
    seen = []
  })

  const checkout = {
    reference: 'pay-1',
    invoiceNumber: 'C12-0007',
    amount: 205_000,
    currency: 'EUR',
    returnUrl: 'https://jobs.test/employer/invoices/7',
  }

  test('a checkout is a form with the reference as its idempotency key', async ({ assert }) => {
    answers = [[200, session()]]
    assert.deepEqual(await stripe.createCheckout(checkout), {
      sessionId: 'cs_test_1',
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
    })
    const [{ method, url, headers, body }] = seen
    assert.equal(`${method} ${url}`, 'POST /v1/checkout/sessions')
    assert.equal(headers.authorization, 'Bearer sk_test_local')
    assert.equal(headers['stripe-version'], '2026-12-16.endive')
    assert.equal(headers['idempotency-key'], 'pay-1')
    assert.match(headers['content-type']!, /^application\/x-www-form-urlencoded/)
    assert.deepEqual(Object.fromEntries(new URLSearchParams(body)), {
      'mode': 'payment',
      'client_reference_id': 'pay-1',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'eur',
      'line_items[0][price_data][unit_amount]': '205000',
      'line_items[0][price_data][product_data][name]': 'Invoice C12-0007',
      'adaptive_pricing[enabled]': 'false',
      'metadata[reference]': 'pay-1',
      'payment_intent_data[metadata][reference]': 'pay-1',
      'payment_intent_data[transfer_group]': 'pay-1',
      'success_url': checkout.returnUrl,
      'cancel_url': checkout.returnUrl,
    })
  })

  test('sends the same request again on a retry', async ({ assert }) => {
    answers = ['hang', [500, failure('api_error')], [200, session()]]
    for (const why of [/no answer/, /status 500/]) {
      const error = await stripe.createCheckout(checkout).catch((caught) => caught)
      assert.instanceOf(error, PaymentProviderError)
      assert.match(error.message, why)
      // Maybe it worked and only the answer was lost.
      assert.isFalse(error.nothingHappened)
    }
    await stripe.createCheckout(checkout)
    assert.lengthOf(seen, 3)
    assert.equal(new Set(seen.map(({ body }) => body)).size, 1)
    assert.deepEqual([...new Set(seen.map(({ headers }) => headers['idempotency-key']))], ['pay-1'])
  })

  test('status {0} with {1}: certain that nothing happened is {3}')
    .with([
      [400, 'invalid_request_error', 'amount_too_small', true],
      [402, 'card_error', undefined, true],
      [429, 'invalid_request_error', 'rate_limit', true],
      [400, 'idempotency_error', undefined, false],
      [409, 'invalid_request_error', 'idempotency_key_in_use', false],
      [503, 'api_error', undefined, false],
    ] as const)
    .run(async ({ assert }, [status, type, code, certain]) => {
      answers = [[status, failure(type, code)]]
      const error = await stripe.createCheckout(checkout).catch((caught) => caught)
      assert.equal(error.nothingHappened, certain)
      assert.notInclude(error.message, 'Jane')
    })

  test('refuses an answer from the other mode', async ({ assert }) => {
    answers = [[200, session({ livemode: true })]]
    await assert.rejects(() => stripe.createCheckout(checkout), /other mode/)
    answers = [[200, { id: 'cs_1' }]]
    await assert.rejects(() => stripe.createCheckout(checkout), /odd answer/)
  })

  test('reads where a payment is: {0}')
    .with([
      ['open', session()],
      ['expired', session({ status: 'expired' })],
      [
        'processing',
        session({
          status: 'complete',
          payment_intent: intent({ status: 'processing', amount_received: 0 }),
        }),
      ],
      [
        'failed',
        session({
          status: 'complete',
          payment_intent: intent({ status: 'requires_payment_method', amount_received: 0 }),
        }),
      ],
    ] as const)
    .run(async ({ assert }, [status, body]) => {
      answers = [[200, body]]
      const payment = await stripe.readPayment('cs_test_1')
      assert.equal(payment.status, status)
      assert.isNull(payment.sourceId)
      assert.deepEqual(payment.reversals, [])
      assert.equal(payment.url !== null, status === 'open')
      assert.equal(seen[0].url, '/v1/checkout/sessions/cs_test_1?expand%5B%5D=payment_intent')
    })

  test('a paid one says what was really paid, with refunds and disputes', async ({ assert }) => {
    const paid = session({
      status: 'complete',
      payment_status: 'paid',
      payment_intent: intent({ amount_received: 204_000 }),
    })
    const taken = [{ amount: -9000 }]
    answers = [
      [200, paid],
      // The two are asked for at once, so both get everything.
      ...Array.from({ length: 2 }, (): Answer => [200, list()]),
    ]
    assert.deepInclude(await stripe.readPayment('cs_test_1'), {
      status: 'paid',
      amount: 204_000,
      currency: 'EUR',
      paymentId: 'pi_1',
      sourceId: 'ch_1',
      reversals: [],
    })
    assert.sameMembers(
      seen.slice(1).map(({ url }) => url),
      ['/v1/refunds?payment_intent=pi_1&limit=100', '/v1/disputes?payment_intent=pi_1&limit=100']
    )

    const states: Array<[object, string, boolean]> = [
      [{ status: 'needs_response', balance_transactions: taken }, 'held', true],
      [{ status: 'warning_needs_response', balance_transactions: [] }, 'none', true],
      [{ status: 'warning_closed', balance_transactions: [] }, 'none', false],
      [{ status: 'won', balance_transactions: [...taken, { amount: 9000 }] }, 'none', false],
      [{ status: 'lost', balance_transactions: taken }, 'gone', false],
      [{ status: 'succeeded' }, 'gone', false],
      [{ status: 'pending' }, 'gone', true],
      [{ status: 'failed' }, 'none', false],
    ]
    for (const [row, state, undecided] of states) {
      const one = list({ id: 'x_1', amount: 9000, balance_transactions: [], ...row })
      const isDispute = Object.hasOwn(row, 'balance_transactions')
      const reader = new StripePayments({
        ...options,
        baseUrl: await alwaysAnswer(paid, isDispute, one),
      })
      const { reversals } = await reader.readPayment('cs_test_1')
      assert.deepEqual(reversals, [
        { id: 'x_1', kind: isDispute ? 'dispute' : 'refund', state, amount: 9000, undecided },
      ] as any)
    }
  })

  /** Answers by path instead of in order. */
  async function alwaysAnswer(paid: object, disputes: boolean, one: object) {
    const server = createServer((request, response) => {
      const path = request.url!
      const hit = path.startsWith(disputes ? '/v1/disputes' : '/v1/refunds')
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(path.startsWith('/v1/checkout') ? paid : hit ? one : list()))
      response.on('finish', () => path.startsWith('/v1/checkout') || server.closeIdleConnections())
    })
    server.unref()
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  test('closing a page that is closed already is fine, a paid one is not', async ({ assert }) => {
    answers = [[200, session({ status: 'expired' })]]
    await stripe.closeCheckout('cs_test_1')
    assert.equal(seen[0].url, '/v1/checkout/sessions/cs_test_1/expire')

    const refused: Answer = [400, failure('invalid_request_error')]
    answers = [refused, [200, session({ status: 'expired' })]]
    await stripe.closeCheckout('cs_test_1')

    answers = [refused, [200, session({ status: 'complete' })]]
    await assert.rejects(() => stripe.closeCheckout('cs_test_1'), /status 400/)
  })

  test('makes an account that can only receive', async ({ assert }) => {
    answers = [[200, account('restricted')]]
    const made = await stripe.createAccount({
      reference: 'account-1',
      email: 'ann@example.com',
      country: 'DE',
    })
    assert.deepEqual(made, { accountId: 'acct_1' })
    const [{ method, url, headers, body }] = seen
    assert.equal(`${method} ${url}`, 'POST /v2/core/accounts')
    assert.equal(headers['content-type'], 'application/json')
    assert.equal(headers['idempotency-key'], 'account-1')
    const sent = JSON.parse(body)
    assert.equal(sent.contact_email, 'ann@example.com')
    assert.deepEqual(sent.identity, { country: 'de' })
    assert.deepEqual(Object.keys(sent.configuration), ['recipient'])
  })

  test('an account with {0} is {1}')
    .with([
      [account('active'), 'ready'],
      [account('pending'), 'checking'],
      [account('restricted'), 'incomplete'],
      [account('rejected'), 'incomplete'],
      [account('active', { closed: true }), 'closed'],
      [account('active', { configuration: null }), 'incomplete'],
    ] as const)
    .run(async ({ assert }, [body, status]) => {
      answers = [[200, body]]
      assert.deepEqual(await stripe.readAccount('acct_1'), { status } as any)
      assert.equal(seen[0].url, '/v2/core/accounts/acct_1?include%5B0%5D=configuration.recipient')
    })

  test('an account that is gone is closed, and an error is no answer', async ({ assert }) => {
    answers = [[404, failure('invalid_request_error', 'not_found')]]
    assert.deepEqual(await stripe.readAccount('acct_1'), { status: 'closed' })
    answers = [[500, {}]]
    await assert.rejects(() => stripe.readAccount('acct_1'))
  })

  test('asks for a new link each time', async ({ assert }) => {
    const urls = { returnUrl: 'https://jobs.test/a', refreshUrl: 'https://jobs.test/b' }
    const link = { object: 'v2.core.account_link', url: 'https://connect.stripe.com/x' }
    answers = [
      [200, { ...link, livemode: false }],
      [200, link],
      [200, { ...link, livemode: true }],
    ]
    const url = await stripe.accountUrl({ accountId: 'acct_1', page: 'setup', ...urls })
    assert.equal(url, 'https://connect.stripe.com/x')
    await stripe.accountUrl({ accountId: 'acct_1', page: 'dashboard', ...urls })
    assert.deepEqual(JSON.parse(seen[0].body).use_case, {
      type: 'account_onboarding',
      account_onboarding: { return_url: urls.returnUrl, refresh_url: urls.refreshUrl },
    })
    assert.deepEqual(JSON.parse(seen[1].body).use_case, {
      type: 'account_dashboard',
      account_dashboard: { refresh_url: urls.refreshUrl },
    })
    assert.isUndefined(seen[0].headers['idempotency-key'])
    await assert.rejects(
      () => stripe.accountUrl({ accountId: 'acct_1', page: 'setup', ...urls }),
      /other mode/
    )
  })

  test('transfers from the payment it belongs to and finds it again', async ({ assert }) => {
    answers = [
      [200, transfer()],
      [200, list(transfer({ id: 'tr_0', metadata: {} }), transfer({ amount_reversed: 500 }))],
      [200, list()],
    ]
    const sent = await stripe.createTransfer({
      reference: 'payout-1',
      amount: 200_000,
      currency: 'EUR',
      accountId: 'acct_1',
      sourceId: 'ch_1',
      invoiceNumber: 'C12-0007',
    })
    const expected = { transferId: 'tr_1', amount: 200_000, currency: 'EUR', reversed: 0 }
    assert.deepEqual(sent, expected)
    assert.equal(seen[0].headers['idempotency-key'], 'payout-1')
    assert.deepEqual(Object.fromEntries(new URLSearchParams(seen[0].body)), {
      'amount': '200000',
      'currency': 'eur',
      'destination': 'acct_1',
      'source_transaction': 'ch_1',
      'description': 'Invoice C12-0007',
      'metadata[reference]': 'payout-1',
    })
    const search = { reference: 'payout-1', paymentReference: 'pay-1' }
    assert.deepEqual(await stripe.findTransfer(search), { ...expected, reversed: 500 })
    assert.equal(seen[1].url, '/v1/transfers?transfer_group=pay-1&limit=100')
    assert.isNull(await stripe.findTransfer(search))
  })
})

test.group('Stripe payments: webhooks', () => {
  const stripe = new StripePayments(options)
  const now = () => Math.floor(Date.now() / 1000)

  function signed(body: string, secret = options.webhookSecret, at = now()) {
    return { 'stripe-signature': `t=${at},v1=${sign(body, secret, at)}` }
  }
  const event = (type: string, object: object, changes: object = {}) =>
    JSON.stringify({ id: 'evt_1', livemode: false, type, data: { object }, ...changes })

  test('{0}')
    .with([
      [
        'checkout.session.completed',
        { id: 'cs_1', metadata: { reference: 'pay-1' }, payment_intent: 'pi_1' },
        { kind: 'payment', reference: 'pay-1', sessionId: 'cs_1', paymentId: 'pi_1' },
      ],
      [
        'checkout.session.expired',
        { id: 'cs_1', metadata: {}, client_reference_id: 'pay-1', payment_intent: null },
        { kind: 'payment', reference: 'pay-1', sessionId: 'cs_1', paymentId: null },
      ],
      [
        'charge.dispute.created',
        { id: 'du_1', metadata: {}, payment_intent: 'pi_1' },
        { kind: 'payment', reference: null, sessionId: null, paymentId: 'pi_1' },
      ],
      [
        'charge.refunded',
        { id: 'ch_1', metadata: { reference: 'pay-1' }, payment_intent: 'pi_1' },
        { kind: 'payment', reference: 'pay-1', sessionId: null, paymentId: 'pi_1' },
      ],
      [
        'transfer.reversed',
        { id: 'tr_1', metadata: { reference: 'payout-1' } },
        { kind: 'transfer', reference: 'payout-1', transferId: 'tr_1' },
      ],
    ] as const)
    .run(({ assert }, [type, object, about]) => {
      const body = event(type, object)
      assert.deepEqual(stripe.parseWebhook(body, signed(body)), { id: 'evt_1', about } as any)
    })

  test('events of accounts come with a secret of their own', ({ assert }) => {
    const body = JSON.stringify({
      id: 'evt_2',
      object: 'v2.core.event',
      livemode: false,
      type: 'v2.core.account[configuration.recipient].capability_status_updated',
      related_object: { id: 'acct_1', type: 'v2.core.account' },
    })
    assert.deepEqual(stripe.parseWebhook(body, signed(body, options.accountsWebhookSecret)), {
      id: 'evt_2',
      about: { kind: 'account', accountId: 'acct_1' },
    })
  })

  test('ignores the other mode and what does not matter here', ({ assert }) => {
    const live = event('checkout.session.completed', { id: 'cs_1' }, { livemode: true })
    assert.isNull(stripe.parseWebhook(live, signed(live)))
    const other = event('customer.created', { id: 'cus_1' })
    assert.isNull(stripe.parseWebhook(other, signed(other)))
  })

  test('refuses what Stripe did not sign', ({ assert }) => {
    const body = event('checkout.session.completed', { id: 'cs_1' })
    const refused = [
      {},
      signed(body, 'whsec_other'),
      signed(body, options.webhookSecret, now() - 3600),
      signed(body + ' '),
    ]
    for (const headers of refused) {
      assert.throws(() => stripe.parseWebhook(body, headers), WebhookRejected as any)
    }
  })
})

test.group('Payments: configuration', () => {
  const base = {
    name: 'stripe',
    inProduction: true,
    mockAllowed: false,
    secretKey: 'rk_live_x',
    webhookSecret: 'whsec_x',
    currencies: 'eur, GBP',
    identity: { name: 'stripe', stripeKey: 'sk_live_y' },
  }

  test('real money with real identity checks', ({ assert }) => {
    const provider = paymentsFromConfig(base)!
    assert.isFalse(provider.test)
    assert.isTrue(provider.takes('EUR'))
    assert.isFalse(provider.takes('USD'))
    assert.isNull(paymentsFromConfig({ ...base, name: '' }))
  })

  test('refuses {0}')
    .with([
      ['an unknown name', { name: 'paypal' }, /known are/],
      ['no identity checks', { identity: { name: undefined } }, /IDENTITY_PROVIDER/],
      ['live money with mock identities', { identity: { name: 'mock' } }, /only a test/],
      [
        'live money with a test key for identities',
        { identity: { name: 'stripe', stripeKey: 'sk_test_y' } },
        /only a test/,
      ],
      ['a test key with real identities', { secretKey: 'sk_test_x' }, /Use both/],
      ['something that is no secret key', { secretKey: 'pk_live_x' }, /starts with/],
      ['a missing secret', { webhookSecret: '' }, /STRIPE_PAYMENTS_WEBHOOK_SECRET/],
      ['no currencies', { currencies: undefined }, /PAYMENTS_CURRENCIES/],
      ['a currency nobody can offer', { currencies: 'EUR,XYZ' }, /takes one or more/],
      ['the mock in production', { name: 'mock' }, /PAYMENTS_MOCK_IN_PRODUCTION/],
    ] as const)
    .run(({ assert }, [, changes, message]) => {
      assert.throws(() => paymentsFromConfig({ ...base, ...changes } as any), message)
    })

  test('the kind of a key', ({ assert }) => {
    assert.isTrue(isLiveKey('sk_live_1'))
    assert.isFalse(isLiveKey('rk_test_1'))
    assert.throws(() => isLiveKey('live'))
  })
})
