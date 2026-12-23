import { test } from '@japa/runner'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { definePlans } from '#domain/plans'
import { priceTextOf, forgetPrices } from '#services/billing/prices'
import { billingFromConfig } from '#services/billing/registry'
import StripeBilling from '#services/billing/stripe'
import { WebhookRejected } from '#services/identity/provider'
import { sign } from '#services/identity/signature'
import { PaymentProviderError } from '#services/payments/provider'

/**
 * The adapter against a local server that answers with the payloads of
 * Stripe's documentation. None of this has talked to Stripe itself.
 */
type Seen = { method: string; path: string; headers: IncomingMessage['headers']; body: string }
type Answer = [number, unknown] | 'hang'

const customer = (changes: object = {}) => ({
  id: 'cus_1',
  object: 'customer',
  livemode: false,
  ...changes,
})
const subscription = (changes: object = {}) => ({
  id: 'sub_1',
  object: 'subscription',
  livemode: false,
  status: 'active',
  created: 1_790_000_000,
  cancel_at: null,
  cancel_at_period_end: false,
  items: {
    object: 'list',
    data: [{ id: 'si_1', price: { id: 'price_1' }, current_period_end: 1_800_000_000 }],
  },
  ...changes,
})
const session = (changes: object = {}) => ({
  id: 'cs_test_1',
  object: 'checkout.session',
  livemode: false,
  status: 'open',
  url: 'https://checkout.stripe.com/c/pay/cs_test_1',
  ...changes,
})
const price = (changes: object = {}) => ({
  id: 'price_1',
  object: 'price',
  livemode: false,
  billing_scheme: 'per_unit',
  currency: 'eur',
  unit_amount: 4900,
  recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
  tax_behavior: 'exclusive',
  ...changes,
})
const list = (...data: object[]) => ({ object: 'list', data, has_more: false })
const failure = (type: string, code?: string) => ({
  error: { type, code, message: 'Jane Doe, 4242 4242' },
})

test.group('Stripe billing: calls', (group) => {
  let answers: Answer[] = []
  let seen: Seen[] = []
  let stripe: StripeBilling

  group.setup(async () => {
    const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
      let body = ''
      for await (const chunk of request) body += chunk
      const { method, url, headers } = request
      seen.push({ method: method!, path: decodeURIComponent(url!), headers, body })
      const answer = answers.shift() ?? [500, {}]
      if (answer === 'hang') return
      response.writeHead(answer[0], { 'content-type': 'application/json' })
      response.end(JSON.stringify(answer[1]))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    stripe = new StripeBilling({
      secretKey: 'sk_test_local',
      webhookSecret: 'whsec_billing',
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
    forgetPrices()
  })

  const calls = () => seen.map(({ method, path }) => `${method} ${path}`)
  const form = (at = 0) => Object.fromEntries(new URLSearchParams(seen[at].body))

  test('a customer has the name of the company and nothing about a person', async ({ assert }) => {
    answers = [[200, customer()]]
    assert.deepEqual(await stripe.createCustomer({ reference: 'ref-1', name: 'Acme' }), {
      customerId: 'cus_1',
    })
    assert.deepEqual(calls(), ['POST /v1/customers'])
    assert.deepEqual(form(), { 'name': 'Acme', 'metadata[reference]': 'ref-1' })
    assert.equal(seen[0].headers['stripe-version'], '2026-12-16.endive')
    assert.match(seen[0].headers['idempotency-key'] as string, /^ref-1-/)
  })

  test('a retry has the same key, and one with another name has not', async ({ assert }) => {
    answers = ['hang', [200, customer()], [200, customer()]]
    const error = await stripe
      .createCustomer({ reference: 'r', name: 'A' })
      .catch((caught) => caught)
    assert.instanceOf(error, PaymentProviderError)
    assert.isFalse(error.nothingHappened)
    await stripe.createCustomer({ reference: 'r', name: 'A' })
    await stripe.createCustomer({ reference: 'r', name: 'B' })
    const keys = seen.map(({ headers }) => headers['idempotency-key'])
    assert.equal(keys[0], keys[1])
    assert.notEqual(keys[1], keys[2])
  })

  test('a checkout is for a subscription of this customer', async ({ assert }) => {
    answers = [[200, session()]]
    const page = await stripe.createCheckout({
      reference: 'ref-2',
      customerId: 'cus_1',
      price: 'price_1',
      paidUrl: 'https://jobs.test/employer/billing?paid=1',
      backUrl: 'https://jobs.test/employer/billing',
    })
    assert.deepEqual(page, { id: 'cs_test_1', status: 'open', url: session().url })
    assert.deepEqual(calls(), ['POST /v1/checkout/sessions'])
    assert.equal(seen[0].headers['idempotency-key'], 'ref-2')
    assert.deepEqual(form(), {
      'mode': 'subscription',
      'customer': 'cus_1',
      'client_reference_id': 'ref-2',
      'line_items[0][price]': 'price_1',
      'line_items[0][quantity]': '1',
      'adaptive_pricing[enabled]': 'false',
      'metadata[reference]': 'ref-2',
      'subscription_data[metadata][reference]': 'ref-2',
      'success_url': 'https://jobs.test/employer/billing?paid=1',
      'cancel_url': 'https://jobs.test/employer/billing',
    })
  })

  test('closing a page: fine when it is closed already, not when it was paid', async ({
    assert,
  }) => {
    const refused: Answer = [400, failure('invalid_request_error')]
    answers = [[200, session({ status: 'expired' })]]
    await stripe.closeCheckout('cs_test_1')
    assert.deepEqual(calls(), ['POST /v1/checkout/sessions/cs_test_1/expire'])
    answers = [refused, [200, session({ status: 'expired' })]]
    await stripe.closeCheckout('cs_test_1')
    answers = [refused, [200, session({ status: 'complete' })]]
    const error = await stripe.closeCheckout('cs_test_1').catch((caught) => caught)
    assert.isTrue(error.nothingHappened)
    assert.notInclude(error.message, 'Jane')
  })

  test('the portal opens for the customer', async ({ assert }) => {
    answers = [[200, { object: 'billing_portal.session', livemode: false, url: 'https://b.test' }]]
    const returnUrl = 'https://jobs.test/employer/billing'
    assert.equal(await stripe.portalUrl({ customerId: 'cus_1', returnUrl }), 'https://b.test')
    assert.deepEqual(calls(), ['POST /v1/billing_portal/sessions'])
    assert.deepEqual(form(), { customer: 'cus_1', return_url: returnUrl })
  })

  test('reads every subscription, also ended ones', async ({ assert }) => {
    answers = [
      [200, customer()],
      [200, list(subscription(), subscription({ id: 'sub_0', status: 'canceled' }))],
    ]
    const { gone, subscriptions } = await stripe.readCustomer('cus_1')
    assert.isFalse(gone)
    assert.deepEqual(calls(), [
      'GET /v1/customers/cus_1',
      'GET /v1/subscriptions?customer=cus_1&status=all&limit=100',
    ])
    assert.deepEqual(subscriptions[0], {
      id: 'sub_1',
      status: 'active',
      price: 'price_1',
      periodEndsAt: new Date(1_800_000_000_000),
      endsAt: null,
      createdAt: new Date(1_790_000_000_000),
    })
    assert.equal(subscriptions[1].status, 'canceled')
  })

  test('a cancellation shows in either of two fields', async ({ assert }) => {
    for (const [changes, endsAt] of [
      [{ cancel_at: 1_795_000_000 }, 1_795_000_000_000],
      [{ cancel_at_period_end: true }, 1_800_000_000_000],
    ] as const) {
      answers = [
        [200, customer()],
        [200, list(subscription(changes))],
      ]
      const { subscriptions } = await stripe.readCustomer('cus_1')
      assert.equal(subscriptions[0].endsAt?.getTime(), endsAt)
    }
  })

  test('a deleted customer is gone; an unknown one is a fault of ours', async ({ assert }) => {
    answers = [[200, { id: 'cus_1', object: 'customer', deleted: true }]]
    assert.deepEqual(await stripe.readCustomer('cus_1'), { gone: true, subscriptions: [] })
    answers = [[404, failure('invalid_request_error', 'resource_missing')]]
    await assert.rejects(() => stripe.readCustomer('cus_1'), /resource_missing/)
  })

  test('does not guess what a new status or the other mode means', async ({ assert }) => {
    answers = [
      [200, customer()],
      [200, list(subscription({ status: 'hibernating' }))],
    ]
    await assert.rejects(() => stripe.readCustomer('cus_1'), /hibernating/)
    answers = [
      [200, customer()],
      [200, list(subscription({ livemode: true }))],
    ]
    await assert.rejects(() => stripe.readCustomer('cus_1'), /other mode/)
  })

  test('closing ends what can still cost something, then the customer', async ({ assert }) => {
    answers = [
      [200, customer()],
      [
        200,
        list(
          subscription(),
          subscription({ id: 'sub_2', status: 'past_due' }),
          subscription({ id: 'sub_3', status: 'canceled' })
        ),
      ],
      [200, subscription({ status: 'canceled' })],
      [200, subscription({ id: 'sub_2', status: 'canceled' })],
      [200, { id: 'cus_1', object: 'customer', deleted: true }],
    ]
    await stripe.closeCustomer('cus_1')
    assert.deepEqual(calls().slice(2), [
      'DELETE /v1/subscriptions/sub_1',
      'DELETE /v1/subscriptions/sub_2',
      'DELETE /v1/customers/cus_1',
    ])

    seen = []
    answers = [[200, { id: 'cus_1', object: 'customer', deleted: true }]]
    await stripe.closeCustomer('cus_1')
    assert.lengthOf(seen, 1)
  })

  test('a price is shown as Stripe has it, and asked for once', async ({ assert }) => {
    answers = [[200, price()]]
    assert.equal(await priceTextOf(stripe, 'price_1'), '€49.00 a month, tax may be added')
    await priceTextOf(stripe, 'price_1')
    assert.deepEqual(calls(), ['GET /v1/prices/price_1'])
  })

  test('no amount when it is not simple or there is no answer', async ({ assert }) => {
    for (const answer of [
      [200, price({ billing_scheme: 'tiered', unit_amount: null })],
      [200, price({ recurring: { interval: 'month', interval_count: 1, usage_type: 'metered' } })],
      [200, price({ recurring: null })],
      'hang',
    ] as Answer[]) {
      forgetPrices()
      answers = [answer]
      assert.isNull(await priceTextOf(stripe, 'price_1'))
    }
  })
})

test.group('Stripe billing: events', () => {
  const stripe = new StripeBilling({ secretKey: 'sk_test_x', webhookSecret: 'whsec_billing' })
  const parse = (type: string, object: object, changes: object = {}, secret = 'whsec_billing') => {
    const body = JSON.stringify({
      id: 'evt_1',
      type,
      livemode: false,
      data: { object },
      ...changes,
    })
    const time = Math.floor(Date.now() / 1000)
    return stripe.parseWebhook(body, {
      'stripe-signature': `t=${time},v1=${sign(body, secret, time)}`,
    })
  }

  test('{0} says whom to ask about')
    .with([
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'customer.subscription.paused',
      'checkout.session.completed',
      'checkout.session.expired',
      'invoice.paid',
      'invoice.payment_failed',
    ])
    .run(({ assert }, type) => {
      const event = { id: 'evt_1', customerId: 'cus_1' }
      assert.deepEqual(parse(type, { id: 'x_1', customer: 'cus_1' }), event)
      assert.deepEqual(parse(type, { id: 'x_1', customer: { id: 'cus_1' } }), event)
    })

  test('a deleted customer is the object itself', ({ assert }) => {
    assert.deepEqual(parse('customer.deleted', { id: 'cus_1' }), {
      id: 'evt_1',
      customerId: 'cus_1',
    })
  })

  test('leaves alone what is not about plans', ({ assert }) => {
    assert.isNull(parse('charge.refunded', { id: 'ch_1', customer: 'cus_1' }))
    assert.isNull(parse('checkout.session.completed', { id: 'cs_1', customer: null }))
    assert.isNull(parse('invoice.paid', { id: 'in_1', customer: 'cus_1' }, { livemode: true }))
  })

  test('the secret of the other webhook does not open this one', ({ assert }) => {
    assert.throws(
      () => parse('invoice.paid', { customer: 'cus_1' }, {}, 'whsec_payments'),
      WebhookRejected as any
    )
  })
})

test.group('Billing: settings', () => {
  const one = { open_adverts: 1, interviews: 1, talent_searches: 1 }
  const plansWith = (id?: string) =>
    definePlans({
      free: { name: 'Free', limits: one },
      paid: [{ key: 'small', name: 'Small', price: id, limits: one }],
    })
  const config = {
    name: 'stripe',
    inProduction: true,
    mockAllowed: false,
    secretKey: 'sk_test_billing',
    webhookSecret: 'whsec_billing',
    plans: plansWith('price_1'),
    payments: {},
  }

  test('nothing without a provider', ({ assert }) => {
    assert.isNull(billingFromConfig({ ...config, name: undefined }))
    assert.isNull(billingFromConfig({ ...config, name: '' }))
  })

  test('the mock only starts in production when it is meant', ({ assert }) => {
    assert.throws(
      () => billingFromConfig({ ...config, name: 'mock' }),
      /BILLING_MOCK_IN_PRODUCTION/
    )
    const found = billingFromConfig({ ...config, name: 'mock', mockAllowed: true })!
    assert.isTrue(found.provider.test)
    // It sells every plan, also one without a price.
    const free = billingFromConfig({
      ...config,
      name: 'mock',
      inProduction: false,
      plans: plansWith(),
    })!
    assert.lengthOf(free.plans.paid[0].prices, 1)
  })

  test('refuses to start: {why}')
    .with([
      { why: 'known are stripe, mock', changes: { name: 'paypal' } },
      { why: 'needs STRIPE_BILLING_SECRET_KEY', changes: { secretKey: undefined } },
      { why: 'needs STRIPE_BILLING_WEBHOOK_SECRET', changes: { webhookSecret: '' } },
      { why: 'starts with sk_ or rk_', changes: { secretKey: 'pk_live_1' } },
      { why: 'price of at least one plan', changes: { plans: plansWith() } },
      { why: 'is no id of a price', changes: { plans: plansWith('prod_1') } },
      { why: 'have to differ', changes: { payments: { secretKey: 'sk_test_billing' } } },
      { why: 'another webhook', changes: { payments: { webhookSecret: 'whsec_billing' } } },
      {
        why: 'real money',
        changes: { payments: { name: 'stripe', secretKey: 'rk_live_payments' } },
      },
    ])
    .run(({ assert }, { why, changes }) => {
      assert.throws(() => billingFromConfig({ ...config, ...changes }), new RegExp(why))
    })

  test('says whether money moves', ({ assert }) => {
    assert.isTrue(billingFromConfig(config)!.provider.test)
    assert.isFalse(billingFromConfig({ ...config, secretKey: 'rk_live_b' })!.provider.test)
  })
})
