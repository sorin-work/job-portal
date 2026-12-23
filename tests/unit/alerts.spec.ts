import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { describeSearch, isDue } from '#domain/alerts'
import { parseJobSearch } from '#domain/job_search'

test.group('isDue', () => {
  const now = DateTime.fromISO('2026-04-10T08:00:00Z')

  test('a new alert is due', ({ assert }) => {
    assert.isTrue(isDue('daily', null, now))
  })

  test('daily after about a day, with an hour of slack', ({ assert }) => {
    assert.isTrue(isDue('daily', now.minus({ hours: 23, minutes: 10 }), now))
    assert.isFalse(isDue('daily', now.minus({ hours: 20 }), now))
  })

  test('weekly after about a week', ({ assert }) => {
    assert.isFalse(isDue('weekly', now.minus({ days: 5 }), now))
    assert.isTrue(isDue('weekly', now.minus({ days: 7 }), now))
  })

  test('a day is 24 hours, also when the clocks change', ({ assert }) => {
    // Berlin loses the hour after 02:00 on 29 March 2026.
    const last = DateTime.fromISO('2026-03-28T09:00:00', { zone: 'Europe/Berlin' })
    assert.isFalse(isDue('daily', last, last.plus({ hours: 22, minutes: 59 })))
    assert.isTrue(isDue('daily', last, last.plus({ hours: 23 })))
    assert.isTrue(isDue('daily', last.toUTC(), last.plus({ hours: 23 })))
  })
})

test.group('describeSearch', () => {
  test('words, filters and place', ({ assert }) => {
    const search = parseJobSearch({
      q: 'data engineer',
      remote: 'remote',
      seniority: 'senior',
      location: 'Berlin',
    })
    assert.equal(describeSearch(search), '“data engineer”, remote, senior, in Berlin')
  })

  test('no filters at all', ({ assert }) => {
    assert.equal(describeSearch(parseJobSearch({})), 'All new jobs')
  })
})

test.group('describeSearch: more filters', () => {
  test('tag, type and salary', ({ assert }) => {
    const search = parseJobSearch({
      tag: 'rust',
      type: 'contract',
      salary_min: '70000',
      currency: 'GBP',
    })
    assert.equal(describeSearch(search), 'tagged rust, contract, from 70000 GBP')
  })
})
