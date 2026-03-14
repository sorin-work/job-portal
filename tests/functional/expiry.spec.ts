import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import { expireJobs } from '#services/expiry_service'
import { createCompany, createJob } from '#tests/helpers'

test.group('Expiring adverts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('published adverts past their end date become expired', async ({ assert }) => {
    const { company } = await createCompany()
    const old = await createJob(company, { expiresAt: DateTime.now().minus({ minutes: 1 }) })
    const current = await createJob(company)
    const closed = await createJob(company, {
      status: 'closed',
      expiresAt: DateTime.now().minus({ days: 3 }),
    })

    assert.equal(await expireJobs(), 1)
    await Promise.all([old.refresh(), current.refresh(), closed.refresh()])
    assert.equal(old.status, 'expired')
    assert.equal(current.status, 'published')
    assert.equal(closed.status, 'closed')
  })
})
