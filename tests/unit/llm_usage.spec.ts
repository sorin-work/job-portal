import { test } from '@japa/runner'
import {
  DOLLAR,
  addRows,
  budgetLevel,
  callCost,
  costFromDollars,
  costText,
  isFree,
  lastMonths,
  moneyText,
  monthOf,
  monthRange,
  parseMonth,
  priceFromDollars,
  pricesFrom,
  pricesInDollars,
  resetText,
  tokensText,
  type UsageRow,
} from '#domain/llm_usage'

const prices = pricesFrom({ inputPrice: 0.15, outputPrice: 0.6 })

test.group('callCost', () => {
  test('fractions of a cent stay exact', ({ assert }) => {
    // 1200 tokens at $0.15 and 300 at $0.60 per million are $0.00036.
    assert.equal(callCost({ inputTokens: 1200, outputTokens: 300 }, prices), 360_000)
    assert.equal(callCost({ inputTokens: 1, outputTokens: 0 }, prices), 150)
    assert.equal(
      callCost({ inputTokens: 1_000_000, outputTokens: 1_000_000 }, prices),
      0.75 * DOLLAR
    )
  })

  test('less than the smallest unit is rounded up, and nothing is nothing', ({ assert }) => {
    const cheap = { inputPrice: 1, outputPrice: 1 }
    assert.equal(callCost({ inputTokens: 1, outputTokens: 0 }, cheap), 1)
    assert.equal(callCost({ inputTokens: 0, outputTokens: 0 }, cheap), 0)
  })

  test('large numbers do not lose digits', ({ assert }) => {
    const dear = pricesFrom({ inputPrice: 1000, outputPrice: 1000 })
    assert.equal(callCost({ inputTokens: 90_000_001, outputTokens: 0 }, dear), 90_000_001_000_000)
  })

  test('no count or no price is unknown, not zero', ({ assert }) => {
    assert.isNull(callCost({ inputTokens: null, outputTokens: null }, prices))
    assert.isNull(callCost({ inputTokens: 5, outputTokens: null }, prices))
    const inputOnly = { inputPrice: 1_000_000, outputPrice: null }
    assert.isNull(callCost({ inputTokens: 5, outputTokens: 5 }, inputOnly))
    assert.equal(callCost({ inputTokens: 5, outputTokens: 0 }, inputOnly), 5000)
    assert.isNull(
      callCost({ inputTokens: 5, outputTokens: 5 }, { inputPrice: null, outputPrice: null })
    )
  })

  test('a model that costs nothing is free without a count', ({ assert }) => {
    const free = pricesFrom({ inputPrice: 0, outputPrice: 0 })
    assert.equal(callCost({ inputTokens: null, outputTokens: null }, free), 0)
    assert.isTrue(isFree(free))
    assert.isFalse(isFree(prices))
    assert.isFalse(isFree({ inputPrice: null, outputPrice: null }))
  })

  test('prices survive the form and the way back', ({ assert }) => {
    for (const dollars of [0, 0.0375, 0.15, 2.5, 0.000001, 999.999999]) {
      const stored = priceFromDollars(dollars)
      assert.isTrue(Number.isInteger(stored))
      const back = pricesInDollars({ inputPrice: stored, outputPrice: null })
      assert.deepEqual(back, { inputPrice: dollars, outputPrice: null })
    }
    assert.equal(costFromDollars(19.99), 19_990_000_000)
  })
})

test.group('Budgets', () => {
  test('{0} of {1} is {2}')
    .with([
      [0, null, 'ok'],
      [10 ** 15, null, 'ok'],
      [79, 100, 'ok'],
      [80, 100, 'warning'],
      [99, 100, 'warning'],
      [100, 100, 'reached'],
      [101, 100, 'reached'],
      [0, 0, 'reached'],
    ] as Array<[number, number | null, string]>)
    .run(({ assert }, [spent, amount, level]) => {
      assert.equal(budgetLevel(spent, amount), level)
    })
})

test.group('Months', () => {
  test('are calendar months in UTC', ({ assert }) => {
    assert.equal(monthOf(new Date('2026-12-31T23:59:59Z')), '2026-12')
    assert.equal(monthOf(new Date('2027-01-01T00:30:00+01:00')), '2026-12')
    const { from, to } = monthRange('2026-12')
    assert.equal(from.toISOString(), '2026-12-01T00:00:00.000Z')
    assert.equal(to.toISOString(), '2027-01-01T00:00:00.000Z')
    assert.equal(resetText('2026-12'), '1 January 2027')
    assert.deepEqual(lastMonths(new Date('2026-02-28T12:00:00Z'), 3), [
      '2026-02',
      '2026-01',
      '2025-12',
    ])
  })

  test('from an address: {$self} is this month')
    .with([undefined, '', '2026-13', '2026-00', '2027-01', 'x', ['2026-11'], '2026-1'])
    .run(({ assert }, value) => {
      assert.equal(parseMonth(value, new Date('2026-12-22T00:00:00Z')), '2026-12')
    })

  test('from an address: a past month', ({ assert }) => {
    assert.equal(parseMonth('2026-11', new Date('2026-12-22T00:00:00Z')), '2026-11')
  })
})

test.group('What the pages say', () => {
  const row = (overrides: Partial<UsageRow>): UsageRow => ({
    calls: 1,
    failed: 0,
    inputTokens: 10,
    outputTokens: 5,
    uncounted: 0,
    cost: DOLLAR,
    unknownCost: 0,
    ...overrides,
  })

  test('money', ({ assert }) => {
    assert.equal(moneyText(0), '$0.00')
    assert.equal(moneyText(1), 'less than $0.01')
    assert.equal(moneyText(1234.5 * DOLLAR), '$1,234.50')
  })

  test('unknown is said, never shown as zero', ({ assert }) => {
    assert.equal(tokensText(null, 3), 'unknown')
    assert.equal(tokensText(1200, 0), '1,200')
    assert.equal(tokensText(1200, 1), 'at least 1,200')
    assert.equal(costText(row({ cost: 0 })), '$0.00')
    assert.equal(costText(row({ cost: 0, unknownCost: 2 })), 'unknown')
    assert.equal(costText(row({ unknownCost: 2 })), 'at least $1.00')
  })

  test('sums', ({ assert }) => {
    const silent = row({ inputTokens: null, outputTokens: null, uncounted: 1 })
    assert.deepEqual(addRows([row({}), silent]), {
      calls: 2,
      failed: 0,
      inputTokens: 10,
      outputTokens: 5,
      uncounted: 1,
      cost: 2 * DOLLAR,
      unknownCost: 0,
    })
    assert.isNull(addRows([silent]).inputTokens)
  })
})
