import { test } from '@japa/runner'
import {
  canEdit,
  changeRate,
  daysOf,
  differences,
  endProblem,
  engagementState,
  overLimit,
  overlaps,
  rateChangeProblem,
  rateOn,
  readWeek,
  submitFrom,
  sumDays,
  weekToRemindOf,
} from '#domain/engagements'

const MONDAY = '2027-03-29'
const open = { startsOn: '2027-01-01', endsOn: null }
/** From a Wednesday to the Tuesday after next. */
const short = { startsOn: '2027-03-31', endsOn: '2027-04-13' }

test.group('Engagements: dates', () => {
  test('running from the first to the last day', ({ assert }) => {
    assert.equal(engagementState(short, '2027-03-30'), 'upcoming')
    assert.equal(engagementState(short, '2027-03-31'), 'active')
    assert.equal(engagementState(short, '2027-04-13'), 'active')
    assert.equal(engagementState(short, '2027-04-14'), 'ended')
    assert.equal(engagementState(open, '2099-01-01'), 'active')
  })

  test('two of the same person must not share a day', ({ assert }) => {
    assert.isTrue(overlaps(short, { startsOn: '2027-04-13', endsOn: null }))
    assert.isFalse(overlaps(short, { startsOn: '2027-04-14', endsOn: null }))
    assert.isTrue(overlaps(open, short))
    assert.isFalse(overlaps(open, { startsOn: '2026-01-01', endsOn: '2026-12-31' }))
    assert.isTrue(overlaps(open, { startsOn: '2026-01-01', endsOn: null }))
  })

  test('a week has only the days that belong to the engagement', ({ assert }) => {
    assert.equal(daysOf(short, MONDAY)[0], '2027-03-31')
    assert.lengthOf(daysOf(short, MONDAY), 5)
    assert.lengthOf(daysOf(short, '2027-04-05'), 7)
    assert.deepEqual(daysOf(short, '2027-04-12'), ['2027-04-12', '2027-04-13'])
    assert.lengthOf(daysOf(short, '2027-04-19'), 0)
  })

  test('a week is handed in from Friday on, or on an earlier last day', ({ assert }) => {
    assert.equal(submitFrom(short, MONDAY), '2027-04-02')
    assert.equal(submitFrom(short, '2027-04-12'), '2027-04-13')
    assert.equal(submitFrom({ startsOn: '2027-04-03', endsOn: null }, MONDAY), '2027-04-03')
    assert.isNull(submitFrom(short, '2027-04-19'))
  })

  test('an engagement never ends before work that is entered', ({ assert }) => {
    const options = { startsOn: '2027-03-01', today: '2027-03-30', lastWorked: '2027-03-29' }
    assert.isNull(endProblem({ ...options, endsOn: '2027-03-30' }))
    assert.isNull(endProblem({ ...options, endsOn: '2027-12-31' }))
    assert.include(endProblem({ ...options, endsOn: '2027-03-29' })!, 'today')
    // The contractor has flown west, and it is yesterday again.
    assert.include(
      endProblem({ ...options, endsOn: '2027-03-30', lastWorked: '2027-03-31' })!,
      '31 March 2027'
    )
    assert.include(
      endProblem({ ...options, startsOn: '2027-05-01', endsOn: '2027-04-01' })!,
      'before the start'
    )
  })
})

test.group('Engagements: rates', () => {
  const rates = [
    { from: '2027-04-01', rate: 9000 },
    { from: '2027-01-01', rate: 8000 },
  ]
  const problem = (from: string, rate: number, more: object = {}) =>
    rateChangeProblem({
      dates: open,
      rates,
      change: { from, rate },
      today: '2027-04-07',
      approvedUntil: '2027-03-28',
      ...more,
    })

  test('a rate counts from its day until the next', ({ assert }) => {
    assert.equal(rateOn(rates, '2027-01-01'), 8000)
    assert.equal(rateOn(rates, '2027-03-31'), 8000)
    assert.equal(rateOn(rates, '2027-04-01'), 9000)
  })

  test('approved weeks keep theirs', ({ assert }) => {
    assert.include(problem('2027-03-28', 9900)!, '29 March 2027 or later')
    assert.isNull(problem('2027-03-29', 9900))
  })

  test('nothing gets cheaper after it was worked', ({ assert }) => {
    assert.include(problem('2027-04-07', 8500)!, 'future')
    // More than it was on the first day, and less than on a later one.
    assert.include(problem('2027-03-29', 8500)!, 'future')
    assert.isNull(problem('2027-04-08', 8500))
  })

  test('only within the engagement, and only if it is a change', ({ assert }) => {
    assert.include(problem('2026-12-31', 9900, { approvedUntil: null })!, 'within')
    assert.include(problem('2027-04-14', 9900, { dates: short })!, 'within')
    assert.include(problem('2027-04-10', 9000)!, 'already')
  })

  test('a change takes the place of what was planned after it', ({ assert }) => {
    assert.deepEqual(changeRate(rates, { from: '2027-03-29', rate: 9500 }), [
      { from: '2027-01-01', rate: 8000 },
      { from: '2027-03-29', rate: 9500 },
    ])
    assert.lengthOf(changeRate(rates, { from: '2027-04-01', rate: 9500 }), 2)
  })
})

test.group('Timesheets', () => {
  const typed = (rows: Array<[string, string, string?]>) =>
    rows.map(([day, time, note]) => ({ day, time, note: note ?? '' }))
  const read = (rows: Array<[string, string, string?]>, today = '2027-04-02') =>
    readWeek(typed(rows), { dates: short, monday: MONDAY, today })

  test('what is typed becomes minutes', ({ assert }) => {
    const { days, errors } = read([
      ['2027-04-01', '7,5', ' Reports '],
      ['2027-03-31', '8:00'],
      ['2027-04-02', ''],
      ['2027-03-29', ''],
    ])
    assert.deepEqual(errors, {})
    assert.deepEqual(days, [
      { day: '2027-03-31', minutes: 480, note: null },
      { day: '2027-04-01', minutes: 450, note: 'Reports' },
    ])
  })

  test('days outside, days to come and nonsense are refused by field', ({ assert }) => {
    const { errors } = read([
      ['2027-03-30', '8'],
      ['2027-04-03', '8'],
      ['2027-04-01', 'all day'],
      ['2027-04-02', '', 'Forgot the time'],
      ['2027-03-31', '4'],
      ['2027-03-31', '4'],
      ['2026-03-31', '4'],
      ['2027-04-01', '4', 'x'.repeat(501)],
    ])
    assert.include(errors['days.0.time'], 'not part')
    assert.include(errors['days.1.time'], 'not come')
    assert.include(errors['days.2.time'], '7:30')
    assert.include(errors['days.3.time'], 'no time')
    assert.notProperty(errors, 'days.4.time')
    assert.include(errors['days.5.time'], 'twice')
    assert.include(errors['days.6.time'], 'not part')
    assert.include(errors['days.7.note'], '500')
  })

  test('the limit marks, and says by how much', ({ assert }) => {
    assert.equal(overLimit(2400, 2400), 0)
    assert.equal(overLimit(2401, 2400), 1)
  })

  test('only what is with the contractor can be changed', ({ assert }) => {
    assert.deepEqual(
      (['draft', 'returned', 'submitted', 'approved'] as const).map((status) => canEdit(status)),
      [true, true, false, false]
    )
  })

  test('a correction is the difference to everything approved', ({ assert }) => {
    const approved = sumDays([
      [
        { day: '2027-03-31', minutes: 480 },
        { day: '2027-04-01', minutes: 480 },
      ],
      [{ day: '2027-04-01', minutes: -60 }],
    ])
    const wanted = [
      { day: '2027-04-01', minutes: 450, note: null },
      { day: '2027-04-02', minutes: 60, note: null },
    ]
    assert.deepEqual(differences(approved, wanted), [
      { day: '2027-03-31', minutes: -480, note: null },
      { day: '2027-04-01', minutes: 30, note: null },
      { day: '2027-04-02', minutes: 60, note: null },
    ])
    assert.deepEqual(differences(new Map([['2027-04-02', 60]]), [wanted[1]]), [])
  })
})

test.group('Timesheets: the reminder', () => {
  const at = (now: string, engagement: object = {}) =>
    weekToRemindOf({ ...open, timeZone: 'UTC', ...engagement }, new Date(now))

  test('on Monday at nine, where the contractor is', ({ assert }) => {
    assert.isNull(at('2027-04-04T23:00:00Z'))
    assert.isNull(at('2027-04-05T08:59:00Z'))
    assert.equal(at('2027-04-05T09:00:00Z'), MONDAY)
    assert.isNull(at('2027-04-05T09:00:00Z', { timeZone: 'America/New_York' }))
    assert.equal(at('2027-04-04T22:00:00Z', { timeZone: 'Pacific/Auckland' }), MONDAY)
  })

  test('a day late is fine, later is not', ({ assert }) => {
    assert.equal(at('2027-04-06T05:00:00Z'), MONDAY)
    assert.isNull(at('2027-04-07T09:00:00Z'))
  })

  test('only for a week the engagement had a day in', ({ assert }) => {
    assert.equal(at('2027-04-05T10:00:00Z', { startsOn: '2027-04-04' }), MONDAY)
    assert.isNull(at('2027-04-05T10:00:00Z', { startsOn: '2027-04-05' }))
    assert.equal(at('2027-04-05T10:00:00Z', { endsOn: '2027-03-29' }), MONDAY)
    assert.isNull(at('2027-04-05T10:00:00Z', { endsOn: '2027-03-28' }))
  })
})
