import { test } from '@japa/runner'
import {
  addDays,
  formatDay,
  formatWeek,
  localTime,
  mondayOf,
  sundayOf,
  weekDays,
  weekNumber,
  weeksBetween,
} from '#domain/weeks'

test.group('Weeks', () => {
  test('a week starts on Monday, also across a month and a year', ({ assert }) => {
    assert.equal(mondayOf('2027-03-31'), '2027-03-29')
    assert.equal(mondayOf('2027-04-04'), '2027-03-29')
    assert.equal(mondayOf('2027-04-05'), '2027-04-05')
    assert.equal(mondayOf('2027-01-01'), '2026-12-28')
    assert.equal(sundayOf('2026-12-30'), '2027-01-03')
    assert.deepEqual(weekDays('2028-02-28'), [
      '2028-02-28',
      '2028-02-29',
      '2028-03-01',
      '2028-03-02',
      '2028-03-03',
      '2028-03-04',
      '2028-03-05',
    ])
    assert.equal(addDays('2027-03-28', 1), '2027-03-29')
  })

  test('the number of a week belongs to the year of its Thursday', ({ assert }) => {
    assert.deepEqual(weekNumber('2027-01-01'), { year: 2026, week: 53 })
    assert.deepEqual(weekNumber('2027-01-04'), { year: 2027, week: 1 })
    assert.deepEqual(weekNumber('2024-12-30'), { year: 2025, week: 1 })
    assert.deepEqual(weekNumber('2026-06-17'), { year: 2026, week: 25 })
  })

  test('all weeks that two days touch, newest first', ({ assert }) => {
    assert.deepEqual(weeksBetween('2026-12-23', '2027-01-04'), [
      '2027-01-04',
      '2026-12-28',
      '2026-12-21',
    ])
    assert.deepEqual(weeksBetween('2027-01-06', '2027-01-06'), ['2027-01-04'])
    assert.deepEqual(weeksBetween('2027-01-12', '2027-01-06'), [])
  })

  test('which day it is depends on where somebody is', ({ assert }) => {
    // Sunday evening in Greenwich, Monday in Auckland.
    const now = new Date('2027-03-07T20:30:00Z')
    assert.deepEqual(localTime('UTC', now), { day: '2027-03-07', hour: 20 })
    assert.deepEqual(localTime('Pacific/Auckland', now), { day: '2027-03-08', hour: 9 })
    assert.deepEqual(localTime('America/Los_Angeles', now), { day: '2027-03-07', hour: 12 })
    assert.equal(localTime('UTC', new Date('2027-03-07T00:10:00Z')).hour, 0)
  })

  test('in words', ({ assert }) => {
    assert.equal(formatWeek('2027-03-08'), '8 to 14 March 2027')
    assert.equal(formatWeek('2027-03-29'), '29 March to 4 April 2027')
    assert.equal(formatWeek('2026-12-28'), '28 December 2026 to 3 January 2027')
    assert.equal(formatDay('2027-03-08'), 'Monday 8 March')
  })
})
