import { test } from '@japa/runner'
import { readMoney, statedSalaries } from '#domain/stated_salary'

const salary = (min: number | null, max: number | null, currency: string, period: string) => ({
  min,
  max,
  currency,
  period,
})

test.group('statedSalaries', () => {
  test('reads {0}')
    .with([
      ['Berlin, hybrid, 65-80k EUR', salary(65000, 80000, 'EUR', 'year')],
      ['€65,000 to €80,000 per year', salary(65000, 80000, 'EUR', 'year')],
      ['65.000 – 80.000 EUR brutto', salary(65000, 80000, 'EUR', 'year')],
      ['between £65k and £80k', salary(65000, 80000, 'GBP', 'year')],
      ['Salary: 3 200 EUR monthly', salary(3200, 3200, 'EUR', 'month')],
      ['£30/h', salary(30, 30, 'GBP', 'hour')],
      ['up to 80k CHF', salary(null, 80000, 'CHF', 'year')],
      ['we pay €65k+', salary(65000, null, 'EUR', 'year')],
      ['18-22k PLN per month', salary(18000, 22000, 'PLN', 'month')],
      ['Salary 65-80k EUR plus €5k bonus', salary(65000, 80000, 'EUR', 'year')],
      ['pay 65k EUR and 30 days of holiday', salary(65000, 65000, 'EUR', 'year')],
      ['pay 65k EUR, 40 hours a week', salary(65000, 65000, 'EUR', 'year')],
    ] as const)
    .run(({ assert }, [notes, expected]) => assert.deepEqual(statedSalaries(notes), [expected]))

  test('is not sure about {$self}')
    .with([
      'Good salary, team of 5',
      '65-80k',
      'Founded in 2019 with €2m funding',
      'You manage a budget of €200k',
      'We sell our app for $40 per month',
      'CA$90k',
      '90k DKK per month',
      '18-22k PLN',
      '€500 per day',
      '€17.50 per hour',
      'A €5k training allowance per year',
      '40 hours a week, 5 days',
    ])
    .run(({ assert }, notes) => assert.deepEqual(statedSalaries(notes), []))

  test('several salaries', ({ assert }) => {
    assert.deepEqual(statedSalaries('Junior: 40-50k EUR\nSenior: 65-80k EUR'), [
      salary(40000, 50000, 'EUR', 'year'),
      salary(65000, 80000, 'EUR', 'year'),
    ])
  })
})

test('readMoney does not make a range out of two different things', ({ assert }) => {
  assert.deepEqual(
    readMoney('65k EUR - 30 days').map((money) => money.values),
    [[65000], [30]]
  )
})
