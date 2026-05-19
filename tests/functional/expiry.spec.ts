import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import { expireJobs, remindEndingJobs } from '#services/expiry_service'
import AdvertEndingNotification from '#mails/advert_ending_notification'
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

test.group('Ending soon reminders', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('one email three days before the end, not again', async ({ assert }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany()
    const ending = await createJob(company, { expiresAt: DateTime.now().plus({ days: 2 }) })
    await createJob(company, { expiresAt: DateTime.now().plus({ days: 20 }) })

    assert.equal(await remindEndingJobs(), 1)
    assert.equal(await remindEndingJobs(), 0)
    mails.assertQueuedCount(1)
    mails.assertQueued(AdvertEndingNotification, (sent) => sent.message.hasTo(owner.email))
    await ending.refresh()
    assert.isNotNull(ending.reminderSentAt)
  })
})
