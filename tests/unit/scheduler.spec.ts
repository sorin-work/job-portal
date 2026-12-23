import { test } from '@japa/runner'
import { agoText, isQuiet } from '#domain/scheduler'

const now = new Date('2026-04-10T08:00:00Z')
const before = (minutes: number) => new Date(now.getTime() - minutes * 60_000)

test.group('Scheduler: rules', () => {
  test('quiet after an hour, or two rounds where they are further apart', ({ assert }) => {
    assert.isTrue(isQuiet(null, 15, now))
    assert.isFalse(isQuiet(before(16), 15, now))
    assert.isFalse(isQuiet(before(60), 15, now))
    assert.isTrue(isQuiet(before(61), 15, now))
    assert.isFalse(isQuiet(before(200), 120, now))
    assert.isTrue(isQuiet(before(241), 120, now))
  })

  test('how long ago in words', ({ assert }) => {
    assert.equal(agoText(before(-1), now), 'less than a minute ago')
    assert.equal(agoText(before(0.5), now), 'less than a minute ago')
    assert.equal(agoText(before(1), now), '1 minute ago')
    assert.equal(agoText(before(119), now), '119 minutes ago')
    assert.equal(agoText(before(120), now), '2 hours ago')
    assert.equal(agoText(before(47 * 60), now), '47 hours ago')
    assert.equal(agoText(before(3 * 24 * 60), now), '3 days ago')
  })
})
