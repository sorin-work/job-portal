import { test } from '@japa/runner'
import {
  assertBalanced,
  change,
  credited,
  issued,
  paidOut,
  paidOutside,
  received,
  receivedUnmatched,
  reversed,
  sumOf,
  type Postings,
} from '#domain/ledger'

const shares = { subtotal: 200_000, fee: 5000 }
const add = (...all: Postings[]) => all.reduce((sum, one) => change(change(one, {}), sum), {})

test.group('Ledger', () => {
  test('everything it knows adds up to zero', ({ assert }) => {
    const all = [
      issued(shares),
      credited(shares),
      received(205_000),
      receivedUnmatched(7),
      paidOutside(shares),
      paidOut(200_000),
      reversed('held', 300, true),
      reversed('gone', 300, true),
      reversed('gone', 300, false),
      change(reversed('held', 300, true), reversed('gone', 300, true)),
    ]
    for (const postings of all) {
      assertBalanced(postings)
      assert.equal(sumOf(postings), 0)
    }
  })

  test('paid through the site, only the fee is left', ({ assert }) => {
    assert.deepEqual(add(issued(shares), received(205_000), paidOut(200_000)), {
      provider: 5000,
      platform_fee: -5000,
    })
  })

  test('without a fee nothing is left', ({ assert }) => {
    const free = { subtotal: 200_000, fee: 0 }
    assert.notProperty(issued(free), 'platform_fee')
    assert.deepEqual(add(issued(free), received(200_000), paidOut(200_000)), {})
    assert.deepEqual(add(issued(free), paidOutside(free)), {})
  })

  test('paid outside, the fee is there and not at the provider', ({ assert }) => {
    assert.deepEqual(add(issued(shares), paidOutside(shares)), {
      outside: 5000,
      platform_fee: -5000,
    })
  })

  test('a credit note undoes an invoice to the last cent', ({ assert }) => {
    assert.deepEqual(add(issued(shares), credited(shares)), {})
  })

  test('refunded after the payout, both debts stay visible', ({ assert }) => {
    const after = add(
      issued(shares),
      received(205_000),
      paidOut(200_000),
      reversed('gone', 205_000, true)
    )
    // The company owes it again, and the provider's account is short of it.
    assert.deepEqual(after, { company_owes: 205_000, provider: -200_000, platform_fee: -5000 })
    // With a credit note, what is left is what the contractor has too much.
    assert.deepEqual(add(after, credited(shares)), { provider: -200_000, contractor_due: 200_000 })
  })

  test('a dispute goes through its states, in any order and again', ({ assert }) => {
    const order = ['none', 'held', 'held', 'gone', 'held', 'none', 'gone', 'gone'] as const
    let written: Postings = {}
    let before: Postings = {}
    for (const state of order) {
      const now = reversed(state, 900, true)
      const step = change(before, now)
      if (Object.keys(step).length) assertBalanced(step)
      written = add(written, step)
      before = now
      assert.deepEqual(written, now)
    }
    assert.deepEqual(written, reversed('gone', 900, true))
  })

  test('refuses what does not add up', ({ assert }) => {
    assert.throws(() => assertBalanced({ provider: 5, company_owes: -4 }), /do not add up/)
    assert.throws(() => assertBalanced({ provider: 0.5, company_owes: -0.5 }), /whole numbers/)
    assert.throws(() => assertBalanced({ provider: 0 }), /whole numbers/)
  })
})
