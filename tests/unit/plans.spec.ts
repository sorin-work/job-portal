import { test } from '@japa/runner'
import {
  GRACE_DAYS,
  decide,
  definePlans,
  graceEnd,
  mainSubscription,
  planInForce,
  priceText,
  standingOf,
  type Standing,
  type SubscriptionState,
  type SubscriptionStatus,
} from '#domain/plans'

const limits = (adverts: number | null, interviews: number | null, searches: number | null) => ({
  open_adverts: adverts,
  interviews,
  talent_searches: searches,
})

const plans = definePlans({
  free: { name: 'Free', limits: limits(2, 10, 0) },
  paid: [
    { key: 'small', name: 'Small', price: 'price_s2, price_s1', limits: limits(5, 100, 50) },
    { key: 'big', name: 'Big', price: 'price_b', limits: limits(null, 100, 50) },
  ],
})

const now = new Date('2026-12-23T12:00:00Z')
const ask = (changes: Partial<Parameters<typeof decide>[0]> = {}) =>
  decide({ what: 'open_adverts', used: 0, plans, plan: null, standing: 'none', now, ...changes })

test.group('Plans: the file', () => {
  test('a mistake in it is an error: {why}')
    .with([
      { why: 'no key', paid: [{ key: 'Big one', name: '', price: 'p', limits: limits(1, 1, 1) }] },
      { why: 'whole number', paid: [{ key: 'a', name: '', price: 'p', limits: limits(-1, 1, 1) }] },
      {
        why: 'whole number',
        paid: [{ key: 'a', name: '', price: 'p', limits: limits(1.5, 1, 1) }],
      },
      { why: 'two plans', paid: [{ key: 'free', name: '', price: 'p', limits: limits(1, 1, 1) }] },
      {
        why: 'given twice',
        paid: [
          { key: 'a', name: '', price: 'p', limits: limits(1, 1, 1) },
          { key: 'b', name: '', price: 'q,p', limits: limits(1, 1, 1) },
        ],
      },
    ])
    .run(({ assert }, { why, paid }) => {
      const free = { name: 'Free', limits: limits(1, 1, 1) }
      assert.throws(() => definePlans({ free, paid }), new RegExp(why))
    })

  test('a plan without a price stays, and is only not sold', ({ assert }) => {
    const { paid } = definePlans({
      free: { name: 'Free', limits: limits(1, 1, 1) },
      paid: [{ key: 'a', name: 'A', price: undefined, limits: limits(2, 2, 2) }],
    })
    assert.deepEqual(paid[0].prices, [])
  })
})

test.group('Plans: what a company may do', () => {
  test('up to the limit and not one more', ({ assert }) => {
    assert.isTrue(ask({ used: 1 }).allowed)
    const full = ask({ used: 2 })
    assert.isFalse(full.allowed)
    assert.equal(
      full.why,
      'Your company can have 2 open adverts at a time and has 2. Close one to make room for this one, or an owner can choose a bigger plan under Company, Plan.'
    )
  })

  test('after a smaller plan the open ones stay, and it says how many are too many', ({
    assert,
  }) => {
    assert.equal(
      ask({ used: 7, plan: 'small', standing: 'running' }).why,
      'Your company can have 5 open adverts at a time and has 7. Those that are open stay open. Close 3 to make room for this one, or an owner can choose a bigger plan under Company, Plan.'
    )
  })

  test('nothing is offered that does not help', ({ assert }) => {
    const { why } = ask({ what: 'interviews', used: 100, plan: 'small', standing: 'running' })
    assert.equal(
      why,
      "Your company can send out 100 interviews a month, and this month's are used. More can go out from 1 January 2027. Interviews that were sent out go on."
    )
  })

  test('null is no limit, and nothing is allowed at 0', ({ assert }) => {
    assert.isTrue(ask({ used: 5000, plan: 'big', standing: 'running' }).allowed)
    assert.equal(
      ask({ what: 'talent_searches' }).why,
      'Your company cannot search in the talent pool. An owner can choose a bigger plan under Company, Plan.'
    )
  })

  test('without the payment the free limits count, and it says so', ({ assert }) => {
    assert.isTrue(ask({ used: 4, plan: 'small', standing: 'grace' }).allowed)
    const { why } = ask({ used: 4, plan: 'small', standing: 'lapsed' })
    assert.match(why!, /^The payment for your plan is missing, so the free limits count\./)
    assert.match(why!, /Close 3 .* or an owner can settle the payment/)
    assert.match(ask({ used: 4, plan: 'small', standing: 'paused' }).why!, /is paused/)
  })

  test('a plan that is not in the file any more gives the free limits', ({ assert }) => {
    assert.equal(planInForce(plans, 'gone', 'running').key, 'free')
    assert.equal(planInForce(plans, null, 'running').key, 'free')
    assert.equal(planInForce(plans, 'big', 'running').key, 'big')
  })
})

test.group('Plans: subscriptions', () => {
  test('{0} is {1}')
    .with([
      [null, 'none'],
      ['incomplete', 'none'],
      ['incomplete_expired', 'none'],
      ['canceled', 'none'],
      ['trialing', 'running'],
      ['active', 'running'],
      ['paused', 'paused'],
      ['past_due', 'grace'],
      ['unpaid', 'grace'],
    ] as Array<[SubscriptionStatus | null, Standing]>)
    .run(({ assert }, [status, standing]) => {
      assert.equal(standingOf({ status, unpaidSince: null }, now), standing)
    })

  test('a missing payment has time until the last moment of the grace', ({ assert }) => {
    const unpaidSince = new Date('2026-12-01T08:00:00Z')
    const end = graceEnd(unpaidSince)
    assert.equal(end.getTime() - unpaidSince.getTime(), GRACE_DAYS * 86_400_000)
    const at = (time: number) =>
      standingOf({ status: 'past_due', unpaidSince }, new Date(end.getTime() + time))
    assert.equal(at(-1), 'grace')
    assert.equal(at(0), 'lapsed')
  })

  const subscription = (
    id: string,
    status: SubscriptionStatus,
    price = 'price_s2',
    day = 1
  ): SubscriptionState => ({
    id,
    status,
    price,
    periodEndsAt: null,
    endsAt: null,
    createdAt: new Date(Date.UTC(2026, 0, day)),
  })

  test('of several the one that is paid counts, then the bigger, then the newer', ({ assert }) => {
    const main = (...list: SubscriptionState[]) => mainSubscription(list, plans)?.id
    assert.isUndefined(main())
    assert.equal(
      main(subscription('new', 'canceled', 'price_b', 9), subscription('old', 'active')),
      'old'
    )
    assert.equal(main(subscription('a', 'past_due', 'price_b'), subscription('b', 'active')), 'b')
    assert.equal(
      main(subscription('a', 'active', 'price_s1', 9), subscription('b', 'active', 'price_b')),
      'b'
    )
    assert.equal(
      main(subscription('a', 'active', 'price_s1', 1), subscription('b', 'active', 'price_s2', 2)),
      'b'
    )
  })
})

test.group('Plans: prices', () => {
  const price = {
    amount: 4900,
    currency: 'EUR',
    interval: 'month' as const,
    every: 1,
    plusTax: false,
  }

  test('says what the provider says', ({ assert }) => {
    assert.equal(priceText(price), '€49.00 a month')
    assert.equal(
      priceText({ ...price, every: 3, plusTax: true }),
      '€49.00 every 3 months, tax may be added'
    )
  })

  test('says nothing where it could be wrong', ({ assert }) => {
    assert.isNull(priceText(null))
    for (const currency of ['JPY', 'KWD', 'UGX', 'HUF']) {
      assert.isNull(priceText({ ...price, currency }), currency)
    }
  })
})
