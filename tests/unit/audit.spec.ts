import { test } from '@japa/runner'
import { cleanMeta, describeAction } from '#domain/audit'

test.group('audit helpers', () => {
  test('known actions have words, unknown ones fall back to the key', ({ assert }) => {
    assert.equal(describeAction('job.publish'), 'published the advert')
    assert.equal(describeAction('something.else'), 'something.else')
  })

  test('meta keeps short scalars only', ({ assert }) => {
    const meta = cleanMeta({
      from: 'new',
      id: 4,
      ok: true,
      nested: { a: 1 },
      list: [1],
      long: 'x'.repeat(500),
    })
    assert.deepEqual(Object.keys(meta), ['from', 'id', 'ok', 'long'])
    assert.lengthOf(meta.long as string, 200)
  })
})
