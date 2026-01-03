import { test } from '@japa/runner'
import { actionsFor, canDo } from '#domain/job_lifecycle'

test.group('job lifecycle', () => {
  test('a draft can be published or deleted', ({ assert }) => {
    assert.sameMembers(actionsFor('draft'), ['publish', 'delete'])
  })

  test('a published advert can only be closed', ({ assert }) => {
    assert.deepEqual(actionsFor('published'), ['close'])
    assert.isFalse(canDo('delete', 'published'))
  })

  test('closed and expired adverts can be put back up', ({ assert }) => {
    assert.isTrue(canDo('reopen', 'closed'))
    assert.isTrue(canDo('reopen', 'expired'))
    assert.isFalse(canDo('publish', 'closed'))
  })
})
