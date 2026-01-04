import { test } from '@japa/runner'
import { parseJobRef } from '#domain/job_ref'

test.group('parseJobRef', () => {
  test('id and slug', ({ assert }) => {
    assert.deepEqual(parseJobRef('42-senior-go-developer'), { id: 42, slug: 'senior-go-developer' })
  })

  test('id only', ({ assert }) => {
    assert.deepEqual(parseJobRef('7'), { id: 7, slug: '' })
  })

  test('nonsense and ids out of range', ({ assert }) => {
    for (const ref of ['abc', '-1', '0', '1.5', '99999999999', '12-Upper', '']) {
      assert.isNull(parseJobRef(ref), ref)
    }
  })
})
