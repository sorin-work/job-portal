import { test } from '@japa/runner'
import {
  BREAK_MINUTES_MAX,
  breakSeconds,
  breakSecondsLeft,
  isOnBreak,
  moreTimeFrom,
  timeFor,
  unusedBreakSeconds,
} from '#domain/adjustments'

const NOW = new Date('2026-05-04T10:00:00Z')
const inSeconds = (seconds: number) => new Date(NOW.getTime() + seconds * 1000)

test.group('Adjustments', () => {
  test('a half more or double, never less than the limit and in whole units', ({ assert }) => {
    assert.equal(timeFor(30, 'none'), 30)
    assert.equal(timeFor(30, 'half'), 45)
    assert.equal(timeFor(30, 'double'), 60)
    assert.equal(timeFor(25, 'half'), 38)
  })

  test('only the choices on the page count: {$self}')
    .with([undefined, null, '', 'triple', 3, true, ['double'], { half: 1 }, 'toString'])
    .run(({ assert }, sent) => {
      assert.isNull(moreTimeFrom(sent))
    })

  test('a page can say that nobody wants more', ({ assert }) => {
    assert.equal(moreTimeFrom('none'), 'none')
    assert.equal(moreTimeFrom('double'), 'double')
  })

  test('breaks are half of the usual time and have an end', ({ assert }) => {
    assert.equal(breakSeconds(10), 5 * 60)
    assert.equal(breakSeconds(60), BREAK_MINUTES_MAX * 60)
    assert.equal(breakSeconds(180), BREAK_MINUTES_MAX * 60)

    const used = (breakSecondsUsed: number) => ({ breakUntil: null, breakSecondsUsed })
    assert.equal(breakSecondsLeft(10, used(0)), 300)
    assert.equal(breakSecondsLeft(10, used(120)), 180)
    // A few seconds are no break.
    assert.equal(breakSecondsLeft(10, used(295)), 0)
    assert.equal(breakSecondsLeft(10, used(400)), 0)
  })

  test('a break runs until its end, and the rest comes back', ({ assert }) => {
    assert.isTrue(isOnBreak({ breakUntil: inSeconds(1) }, NOW))
    assert.isFalse(isOnBreak({ breakUntil: NOW }, NOW))
    assert.isFalse(isOnBreak({ breakUntil: null }, NOW))
    assert.equal(unusedBreakSeconds({ breakUntil: inSeconds(90) }, NOW), 90)
    assert.equal(unusedBreakSeconds({ breakUntil: inSeconds(-90) }, NOW), 0)
    assert.equal(unusedBreakSeconds({ breakUntil: null }, NOW), 0)
  })
})
