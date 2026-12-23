import { test } from '@japa/runner'
import {
  SMALL_GROUP,
  daysText,
  daysUntil,
  shareText,
  timeText,
  timesOf,
  type Stay,
} from '#domain/waiting_times'

const over = (...days: number[]): Stay[] => days.map((value) => ({ days: value, over: true }))
const waiting = (...days: number[]): Stay[] => days.map((value) => ({ days: value, over: false }))
const times = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index))

test.group('daysUntil', () => {
  test('nobody', ({ assert }) => {
    assert.isNull(daysUntil([], 0.5))
    assert.deepEqual(timesOf([]), { count: 0, unfinished: 0, half: null, slow: null })
  })

  test('one applicant, over or not', ({ assert }) => {
    assert.deepEqual(daysUntil(over(4), 0.5), { days: 4, more: false })
    assert.deepEqual(daysUntil(waiting(4), 0.5), { days: 4, more: true })
  })

  test('when all are over it is the plain median and the plain slow end', ({ assert }) => {
    const all = over(10, 1, 9, 2, 8, 3, 7, 4, 6, 5)
    assert.deepEqual(daysUntil(all, 0.5), { days: 5, more: false })
    assert.deepEqual(daysUntil(all, 0.8), { days: 8, more: false })
    assert.deepEqual(daysUntil(over(3, 3, 3), 0.8), { days: 3, more: false })
  })

  test('those who still wait make it longer, not shorter', ({ assert }) => {
    // Five were quick. Leaving the others out would say "2 days".
    const stays = [...over(1, 1, 2, 2, 3), ...waiting(20, 25, 30, 35, 40, 45)]
    assert.deepEqual(daysUntil(over(1, 1, 2, 2, 3), 0.5), { days: 2, more: false })
    assert.deepEqual(daysUntil(stays, 0.5)!.more, true)
    assert.isAtLeast(daysUntil(stays, 0.5)!.days, 20)
  })

  test('those who came yesterday say nothing about later days', ({ assert }) => {
    // Three of ten left on day 1, then seven were watched and five left on day 8.
    const stays = [...over(1, 1, 1), ...over(8, 8, 8, 8, 8), ...waiting(9, 9)]
    assert.deepEqual(daysUntil(stays, 0.5), { days: 8, more: false })
    // Five newcomers with half a day each do not pull that down.
    assert.deepEqual(daysUntil([...stays, ...waiting(0.5, 0.5, 0.5, 0.5, 0.5)], 0.5), {
      days: 8,
      more: false,
    })
  })

  test('worked by hand', ({ assert }) => {
    // Day 2: 1 of 6 leaves (5/6). Day 3: one is watched no longer. Day 5: 1 of
    // 4 leaves (5/8). Day 7: 1 of 3 leaves (5/12), which is below a half.
    const stays = [...over(2, 5, 7), ...waiting(3, 8, 9)]
    assert.deepEqual(daysUntil(stays, 0.5), { days: 7, more: false })
  })

  test('somebody who leaves on the day another is last seen comes first', ({ assert }) => {
    assert.deepEqual(daysUntil([...waiting(4), ...over(4)], 0.5), { days: 4, more: false })
  })

  test('one old applicant does not speak for hundreds of new ones', ({ assert }) => {
    const stays = [...waiting(...times(200, (index) => index / 100)), ...over(90)]
    const half = daysUntil(stays, 0.5)!
    assert.isTrue(half.more)
    assert.isBelow(half.days, 2)
  })

  test('the slow end is never before the half', ({ assert }) => {
    // A small generator, so that a failure can be repeated.
    let seed = 7
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let round = 0; round < 300; round++) {
      const stays = times(1 + Math.floor(random() * 40), () => ({
        days: Math.floor(random() * 30),
        over: random() < 0.6,
      }))
      const half = daysUntil(stays, 0.5)!
      const slow = daysUntil(stays, 0.8)!
      assert.isAtLeast(slow.days, half.days)
      if (half.more) assert.isTrue(slow.more)
      // At least what it would be if everybody left this minute.
      const now = daysUntil(
        stays.map(({ days }) => ({ days, over: true })),
        0.5
      )!
      if (!half.more) assert.isAtLeast(half.days, now.days)
    }
  })
})

test.group('Small numbers', () => {
  test('no slow end below the threshold', ({ assert }) => {
    const few = timesOf(over(...times(SMALL_GROUP - 1, (index) => index)))
    assert.isNull(few.slow)
    assert.isNotNull(few.half)
    assert.isNotNull(timesOf(over(...times(SMALL_GROUP, (index) => index))).slow)
  })

  test('counts below the threshold, percentages from there', ({ assert }) => {
    assert.equal(shareText(0, 0), '–')
    assert.equal(shareText(3, 7), '3 of 7')
    assert.equal(shareText(3, SMALL_GROUP - 1), `3 of ${SMALL_GROUP - 1}`)
    assert.equal(shareText(3, SMALL_GROUP), '30%')
    assert.equal(shareText(0, 40), '0%')
    assert.equal(shareText(40, 40), '100%')
  })

  test('rounding never says all or nothing when it is not', ({ assert }) => {
    assert.equal(shareText(999, 1000), '99%')
    assert.equal(shareText(1, 1000), 'under 1%')
  })
})

test.group('Days as text', () => {
  test('whole days', ({ assert }) => {
    assert.equal(daysText(0), 'under a day')
    assert.equal(daysText(0.99), 'under a day')
    assert.equal(daysText(1.2), '1 day')
    assert.equal(daysText(0.1 + 0.2 + 0.7), '1 day')
    assert.equal(daysText(6.9999999), '7 days')
    assert.equal(daysText(12.7), '12 days')
  })

  test('a lower limit says so', ({ assert }) => {
    assert.equal(timeText(null), '–')
    assert.equal(timeText({ days: 3.8, more: false }), '3 days')
    assert.equal(timeText({ days: 3.8, more: true }), 'more than 3 days')
    assert.equal(timeText({ days: 0.4, more: true }), 'too early to say')
  })
})
