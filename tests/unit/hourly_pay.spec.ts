import { test } from '@japa/runner'
import {
  amountOf,
  byRate,
  formatMinutes,
  formatMoney,
  formatRate,
  lineAmount,
  parseHours,
  parseRate,
} from '#domain/hourly_pay'

test.group('Hours', () => {
  test('are read as people write them', ({ assert }) => {
    const cases: Array<[string, number | null | undefined]> = [
      ['7:30', 450],
      ['07:05', 425],
      ['0:45', 45],
      ['8', 480],
      ['7.5', 450],
      ['7,5', 450],
      ['7.25', 435],
      ['7.1', 426],
      ['7.33', 440],
      ['24', 1440],
      ['24:00', 1440],
      ['0', 0],
      ['', null],
      ['   ', null],
      ['24:01', undefined],
      ['25', undefined],
      ['7:60', undefined],
      ['7.555', undefined],
      ['-3', undefined],
      ['eight', undefined],
      ['1e1', undefined],
    ]
    for (const [text, minutes] of cases) assert.strictEqual(parseHours(text), minutes, text)
  })

  test('are written as hours and minutes', ({ assert }) => {
    assert.equal(formatMinutes(450), '7:30')
    assert.equal(formatMinutes(0), '0:00')
    assert.equal(formatMinutes(2405), '40:05')
    assert.equal(formatMinutes(-90), '−1:30')
    assert.equal(formatMinutes(45, { sign: true }), '+0:45')
    assert.equal(formatMinutes(0, { sign: true }), '0:00')
  })

  test('of a week may be more than a day has', ({ assert }) => {
    assert.equal(parseHours('37.5', 4800), 2250)
    assert.isUndefined(parseHours('37.5'))
    assert.isUndefined(parseHours('81', 4800))
  })
})

test.group('Money', () => {
  test('is read and written without a detour over fractions', ({ assert }) => {
    assert.equal(parseRate('85.50'), 8550)
    assert.equal(parseRate('85,5'), 8550)
    assert.equal(parseRate(' 85 '), 8500)
    // 1.15 * 100 is 114.99999999999999.
    assert.equal(parseRate('1.15'), 115)
    assert.equal(parseRate('10000'), 1_000_000)
    for (const text of ['', '0', '10000.01', '1.000', '85.505', '-5', '1e3', '€85', '1,000.00']) {
      assert.isNull(parseRate(text), text)
    }
    assert.equal(formatMoney(8550, 'EUR'), '€85.50')
    assert.equal(formatMoney(-8550, 'EUR'), '-€85.50')
    assert.equal(formatRate(8000, 'GBP'), '£80.00 per hour')
  })

  test('is rounded once per rate, half up', ({ assert }) => {
    // 20 minutes at 1.00 are 33 cents, but three times that is an hour.
    assert.equal(lineAmount(20, 100), 33)
    assert.equal(
      amountOf([
        { minutes: 20, rate: 100 },
        { minutes: 20, rate: 100 },
        { minutes: 20, rate: 100 },
      ]),
      100
    )
    // Exactly half a cent.
    assert.equal(lineAmount(30, 3331), 1666)
    assert.equal(lineAmount(1, 29), 0)
    assert.equal(lineAmount(1, 30), 1)
    assert.equal(amountOf([]), 0)
  })

  test('two rates in one week are two lines that add up', ({ assert }) => {
    const rows = [
      { minutes: 455, rate: 3330 },
      { minutes: 455, rate: 3330 },
      { minutes: 425, rate: 3999 },
    ]
    assert.deepEqual(byRate(rows), [
      { minutes: 910, rate: 3330 },
      { minutes: 425, rate: 3999 },
    ])
    assert.equal(amountOf(rows), lineAmount(910, 3330) + lineAmount(425, 3999))
    assert.isTrue(Number.isInteger(amountOf(rows)))
  })
})
