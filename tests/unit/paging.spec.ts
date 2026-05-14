import { test } from '@japa/runner'
import { parsePage } from '#domain/paging'

test.group('parsePage', () => {
  test('whole numbers in range', ({ assert }) => {
    assert.equal(parsePage('3'), 3)
    assert.equal(parsePage(7), 7)
  })

  test('anything else is page one', ({ assert }) => {
    for (const value of ['0', '-2', '1.5', 'abc', '', null, undefined, '5000', ['2']]) {
      assert.equal(parsePage(value), 1)
    }
  })
})
