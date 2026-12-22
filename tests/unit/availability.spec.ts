import { test } from '@japa/runner'
import {
  PERMIT_COUNTRIES,
  canStartBy,
  comparePay,
  convertPay,
  countryName,
  describePreferences,
  formatPay,
  isCalendarDate,
  isTimeZone,
  overlapHours,
  parseAvailabilityFilter,
  sharedPreferences,
  timeZones,
  unanswered,
  type PreferenceAnswers,
} from '#domain/availability'

const nothing: PreferenceAnswers = {
  availableFrom: null,
  hoursPerWeek: null,
  minPay: null,
  shareMinPay: false,
  employmentTypes: [],
  remotePolicies: [],
  timeZone: null,
  workPermits: [],
}

test.group('overlapHours', () => {
  test('the same zone shares the whole day', ({ assert }) => {
    assert.equal(overlapHours('Europe/Berlin', 'Europe/Berlin', '2027-01-15'), 8)
  })

  test('one hour apart, and too far apart', ({ assert }) => {
    assert.equal(overlapHours('Europe/Lisbon', 'Europe/Berlin', '2027-01-15'), 7)
    assert.equal(overlapHours('Europe/Berlin', 'America/Los_Angeles', '2027-01-15'), 0)
  })

  test('across the date line, whichever side is asked', ({ assert }) => {
    // Auckland's 9 to 17 is Los Angeles' 12 to 20 on the day before.
    assert.equal(overlapHours('Pacific/Auckland', 'America/Los_Angeles', '2027-01-15'), 5)
    assert.equal(overlapHours('America/Los_Angeles', 'Pacific/Auckland', '2027-01-15'), 5)
    // 25 hours apart: Kiritimati (+14) and Pago Pago (-11).
    assert.equal(overlapHours('Pacific/Kiritimati', 'Pacific/Pago_Pago', '2027-01-15'), 7)
  })

  test('summer time that starts on different days changes the answer', ({ assert }) => {
    // The US changes on 14 March 2027, Europe on 28 March.
    assert.equal(overlapHours('Europe/Berlin', 'America/New_York', '2027-03-12'), 2)
    assert.equal(overlapHours('Europe/Berlin', 'America/New_York', '2027-03-15'), 3)
    assert.equal(overlapHours('Europe/Berlin', 'America/New_York', '2027-03-29'), 2)
  })

  test('summer time against a zone without it, and the day of the change', ({ assert }) => {
    assert.equal(overlapHours('Europe/Berlin', 'Asia/Kolkata', '2027-01-15'), 3.5)
    assert.equal(overlapHours('Europe/Berlin', 'Asia/Kolkata', '2027-07-15'), 4.5)
    assert.equal(overlapHours('Europe/Berlin', 'Asia/Kolkata', '2027-03-28'), 4.5)
  })

  test('other hours', ({ assert }) => {
    const hours = { from: 8, to: 20 }
    assert.equal(overlapHours('Europe/Berlin', 'America/New_York', '2027-01-15', hours), 6)
  })
})

test.group('Pay across periods', () => {
  test('an hourly rate counts as 40 hours a week, 52 weeks a year', ({ assert }) => {
    const hourly = { amount: 60, currency: 'EUR', period: 'hour' } as const
    assert.equal(convertPay(hourly, 'year').amount, 124_800)
    assert.equal(convertPay(hourly, 'month').amount, 10_400)
    assert.equal(formatPay(hourly), '€60 per hour')
  })

  test('compares, and refuses two currencies', ({ assert }) => {
    const yearly = { amount: 60_000, currency: 'EUR', period: 'year' } as const
    assert.equal(comparePay(yearly, { amount: 5000, currency: 'EUR', period: 'month' }), 0)
    assert.equal(comparePay(yearly, { amount: 29, currency: 'EUR', period: 'hour' }), -1)
    assert.equal(comparePay(yearly, { amount: 28, currency: 'EUR', period: 'hour' }), 1)
    assert.isNull(comparePay(yearly, { amount: 1, currency: 'USD', period: 'year' }))
  })
})

test.group('Dates and zones', () => {
  test('a start date on or before the day fits; no answer is neither', ({ assert }) => {
    assert.isTrue(canStartBy('2027-03-01', '2027-03-01'))
    assert.isTrue(canStartBy('2026-12-31', '2027-03-01'))
    assert.isFalse(canStartBy('2027-03-02', '2027-03-01'))
    assert.isNull(canStartBy(null, '2027-03-01'))
  })

  test('only real dates', ({ assert }) => {
    assert.isTrue(isCalendarDate('2028-02-29'))
    for (const bad of ['2027-02-29', '2027-13-01', '0000-01-01', '1.3.2027', '', null, ['x']]) {
      assert.isFalse(isCalendarDate(bad), String(bad))
    }
  })

  test('only zone names', ({ assert }) => {
    for (const zone of ['UTC', 'Europe/Lisbon', 'America/Argentina/Buenos_Aires', 'Etc/GMT+5']) {
      assert.isTrue(isTimeZone(zone), zone)
    }
    for (const bad of ['+02:00', 'Mars/Olympus', '', 7, null, 'x'.repeat(80)]) {
      assert.isFalse(isTimeZone(bad), String(bad))
    }
    assert.isTrue(timeZones().every(isTimeZone))
  })

  test('every country has a name', ({ assert }) => {
    assert.lengthOf(PERMIT_COUNTRIES, new Set(PERMIT_COUNTRIES).size)
    for (const code of PERMIT_COUNTRIES) assert.notEqual(countryName(code), code)
  })
})

test.group('sharedPreferences', () => {
  const pay = { amount: 60, currency: 'EUR', period: 'hour' } as const

  test('a private minimum pay looks like none at all', ({ assert }) => {
    const answers = { ...nothing, hoursPerWeek: 30 }
    assert.deepEqual(
      sharedPreferences({ ...answers, minPay: pay }),
      sharedPreferences({ ...answers, minPay: null })
    )
    assert.isNull(sharedPreferences({ ...nothing, minPay: pay }))
    assert.isNull(sharedPreferences({ ...nothing, shareMinPay: true }))
  })

  test('a shared one is there, the switch is not', ({ assert }) => {
    const shared = sharedPreferences({ ...nothing, minPay: pay, shareMinPay: true })!
    assert.deepEqual(shared.minPay, pay)
    assert.notProperty(shared, 'shareMinPay')
  })
})

test.group('describePreferences', () => {
  test('says what was answered and nothing else', ({ assert }) => {
    assert.deepEqual(
      describePreferences(
        {
          ...nothing,
          availableFrom: '2027-03-01',
          remotePolicies: ['remote', 'hybrid'],
          workPermits: [
            { country: 'EU', needed: false },
            { country: 'US', needed: true },
          ],
        },
        '2027-01-01'
      ),
      [
        { label: 'Can start', value: '1 March 2027' },
        { label: 'Place of work', value: 'Remote, Hybrid' },
        { label: 'Can work without a permit in', value: 'European Union' },
        { label: 'Would need a work permit for', value: 'United States' },
      ]
    )
  })

  test('a date that has passed is right away', ({ assert }) => {
    const [start] = describePreferences({ ...nothing, availableFrom: '2027-03-01' }, '2027-03-01')
    assert.equal(start.value, 'Right away')
  })
})

test.group('Availability filter', () => {
  test('reads start and hours, and drops anything else', ({ assert }) => {
    assert.deepEqual(parseAvailabilityFilter({ start_by: '2027-03-01', min_hours: '30' }), {
      startBy: '2027-03-01',
      minHours: 30,
    })
    for (const raw of [
      {},
      { start_by: 'soon', min_hours: 'many' },
      { start_by: ['2027-03-01'], min_hours: ['30'] },
      { start_by: '2027-02-31', min_hours: '0' },
      { min_hours: '30.5' },
      { min_hours: '' },
    ]) {
      assert.deepEqual(parseAvailabilityFilter(raw), { startBy: null, minHours: null })
    }
  })

  test('names the questions left open, only those asked', ({ assert }) => {
    const open = { availableFrom: null, hoursPerWeek: null }
    assert.deepEqual(unanswered(open, { startBy: '2027-03-01', minHours: 30 }), [
      'start date',
      'hours',
    ])
    assert.deepEqual(unanswered(open, { startBy: null, minHours: null }), [])
    assert.deepEqual(unanswered({ ...open, hoursPerWeek: 20 }, { startBy: null, minHours: 30 }), [])
  })
})
