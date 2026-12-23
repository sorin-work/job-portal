import { test } from '@japa/runner'
import {
  invoiceLabel,
  linesFor,
  moneyState,
  nextPaymentStatus,
  withFee,
  type ApprovedWeek,
  type Received,
} from '#domain/invoices'

const week = (changes: Partial<ApprovedWeek> = {}): ApprovedWeek => ({
  id: 1,
  monday: '2027-03-08',
  correction: 0,
  minutes: 740,
  amount: 41_070,
  days: [
    { minutes: 400, rate: 3330 },
    { minutes: 340, rate: 3330 },
  ],
  ...changes,
})

test.group('Invoices: lines', () => {
  test('one line for a week at one rate', ({ assert }) => {
    assert.deepEqual(linesFor([week()]), [
      {
        timesheetId: 1,
        description: '8 to 14 March 2027',
        minutes: 740,
        rate: 3330,
        amount: 41_070,
      },
    ])
  })

  test('one for each rate, and always the sum that was approved', ({ assert }) => {
    const mixed = week({
      amount: 555 + 1117,
      days: [
        { minutes: 10, rate: 3330 },
        { minutes: 20, rate: 3350 },
      ],
      minutes: 30,
    })
    assert.deepEqual(
      linesFor([mixed]).map(({ rate, amount }) => [rate, amount]),
      [
        [3330, 555],
        [3350, 1117],
      ]
    )
    // Should the two ever disagree, the approved sum is the one that counts.
    const odd = linesFor([{ ...mixed, amount: 1600 }])
    assert.deepEqual(
      odd.map(({ rate, minutes, amount }) => [rate, minutes, amount]),
      [[null, 30, 1600]]
    )
  })

  test('in the order of the weeks, corrections after theirs', ({ assert }) => {
    const lines = linesFor([
      week({ id: 3, monday: '2027-03-15' }),
      week({
        id: 2,
        correction: 1,
        minutes: -90,
        amount: -4995,
        days: [{ minutes: -90, rate: 3330 }],
      }),
      week(),
    ])
    assert.deepEqual(
      lines.map(({ timesheetId }) => timesheetId),
      [1, 2, 3]
    )
    assert.deepInclude(lines[1], {
      description: 'Correction for 8 to 14 March 2027',
      minutes: -90,
      rate: null,
      amount: -4995,
    })
  })

  test('the total is the sum of the lines for any fee', ({ assert }) => {
    for (const basisPoints of [0, 1, 33, 250, 1234, 5000]) {
      for (const amount of [1, 7, 41_070, 99_999_999]) {
        const lines = linesFor([week({ amount })])
        const all = withFee(lines, basisPoints)
        assert.equal(
          all.lines.reduce((sum, line) => sum + line.amount, 0),
          all.total
        )
        assert.equal(all.subtotal, amount)
        assert.equal(all.lines.length, all.fee ? 2 : 1)
      }
    }
    assert.equal(withFee(linesFor([week()]), 250).lines[1].description, 'Fee of this site, 2.5%')
  })

  test('labels', ({ assert }) => {
    assert.equal(invoiceLabel({ companyId: 12, number: 7, test: false }), 'C12-0007')
    assert.equal(invoiceLabel({ companyId: 12, number: 12345, test: true }), 'TEST-C12-12345')
  })
})

test.group('Invoices: payments', () => {
  test('{0} and then {1} is {2}')
    .with([
      ['starting', 'open', 'open'],
      ['starting', 'paid', 'paid'],
      ['open', 'processing', 'processing'],
      ['processing', 'open', 'processing'],
      ['processing', 'failed', 'failed'],
      ['paid', 'processing', 'paid'],
      ['paid', 'failed', 'paid'],
      ['expired', 'open', 'expired'],
      ['expired', 'paid', 'paid'],
      ['failed', 'paid', 'paid'],
    ] as const)
    .run(({ assert }, [current, incoming, next]) => {
      assert.equal(nextPaymentStatus(current, incoming), next)
    })

  test('where the money is', ({ assert }) => {
    const paid = (...reversals: Received['reversals']): Received => ({
      matched: true,
      amount: 100,
      reversals,
    })
    const back = (state: 'none' | 'held' | 'gone', amount = 100, undecided = false) => ({
      state,
      amount,
      undecided,
    })
    const stray = (...reversals: Received['reversals']) => ({
      ...paid(...reversals),
      matched: false,
    })

    assert.equal(moneyState(100, [paid()]), 'complete')
    assert.equal(moneyState(100, []), 'gone')
    assert.equal(moneyState(100, [paid(back('gone'))]), 'gone')
    assert.equal(moneyState(100, [paid(back('gone', 60), back('gone', 40))]), 'gone')
    assert.equal(moneyState(100, [paid(back('gone', 60))]), 'unclear')
    assert.equal(moneyState(100, [paid(back('held', 100, true))]), 'unclear')
    // An inquiry takes no money and is no all-clear either.
    assert.equal(moneyState(100, [paid(back('none', 100, true))]), 'unclear')
    assert.equal(moneyState(100, [paid(back('none'))]), 'complete')
    assert.equal(moneyState(100, [paid(back('gone')), paid()]), 'complete')
    assert.equal(moneyState(100, [paid(), stray()]), 'unclear')
    assert.equal(moneyState(100, [paid(), stray(back('gone'))]), 'complete')
  })
})
