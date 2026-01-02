import { test } from '@japa/runner'
import { formatSalary } from '#domain/salary'

test.group('formatSalary', () => {
  test('a range', ({ assert }) => {
    assert.equal(
      formatSalary({ min: 40000, max: 55000, currency: 'EUR', period: 'year' }),
      '€40,000 to €55,000 per year'
    )
  })

  test('only a lower or an upper bound', ({ assert }) => {
    assert.equal(
      formatSalary({ min: 30, max: null, currency: 'GBP', period: 'hour' }),
      'From £30 per hour'
    )
    assert.equal(
      formatSalary({ min: null, max: 90000, currency: 'USD', period: null }),
      'Up to US$90,000 per year'
    )
  })

  test('nothing to show', ({ assert }) => {
    assert.isNull(formatSalary({ min: null, max: null, currency: 'EUR', period: 'year' }))
    assert.isNull(formatSalary({ min: 1000, max: 2000, currency: null, period: 'month' }))
  })
})
