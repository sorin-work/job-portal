import { test } from '@japa/runner'
import { summariseRatings } from '#domain/ratings'

test.group('summariseRatings', () => {
  test('no ratings', ({ assert }) => {
    assert.deepEqual(summariseRatings([]), { average: null, count: 0, split: false })
  })

  test('average with one decimal', ({ assert }) => {
    assert.deepEqual(summariseRatings([4, 5, 4]), { average: 4.3, count: 3, split: false })
  })

  test('flags a split team', ({ assert }) => {
    assert.isTrue(summariseRatings([1, 5]).split)
    assert.isFalse(summariseRatings([2, 4]).split)
  })
})
