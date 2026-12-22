import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import JobAlert from '#models/job_alert'
import JobAlertDigest from '#mails/job_alert_digest'
import { sendDueAlerts } from '#services/alert_service'
import { createCompany, createJob, createUser } from '#tests/helpers'

test.group('Job alerts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('a candidate saves a search as an alert, normalised', async ({ client, assert }) => {
    const candidate = await createUser()
    await client
      .post('/alerts')
      .form({ query: 'remote=remote,bogus&q=rust&page=4', frequency: 'weekly' })
      .withCsrfToken()
      .loginAs(candidate)

    const alert = await JobAlert.findByOrFail('user_id', candidate.id)
    assert.equal(alert.query, 'q=rust&remote=remote')
    assert.equal(alert.name, '“rust”, remote')
    assert.equal(alert.frequency, 'weekly')
  })

  test('at most ten alerts', async ({ client, assert }) => {
    const candidate = await createUser()
    for (let i = 0; i < 11; i++) {
      await client
        .post('/alerts')
        .form({ query: `q=word${i}`, frequency: 'daily' })
        .withCsrfToken()
        .loginAs(candidate)
    }
    assert.lengthOf(await JobAlert.query().where('user_id', candidate.id), 10)
  })

  test('due alerts email new matching jobs once', async ({ assert }) => {
    const { mails } = mail.fake()
    const { company } = await createCompany()
    const candidate = await createUser()
    const alert = await JobAlert.create({
      userId: candidate.id,
      name: 'Go jobs',
      query: 'q=golang',
      frequency: 'daily',
    })
    alert.createdAt = DateTime.now().minus({ days: 2 })
    await alert.save()
    await createJob(company, {
      title: 'Golang Developer',
      publishedAt: DateTime.now().minus({ hours: 3 }),
    })
    await createJob(company, { title: 'Chef', publishedAt: DateTime.now().minus({ hours: 3 }) })

    assert.equal(await sendDueAlerts(), 1)
    mails.assertQueued(JobAlertDigest, (sent) => {
      const html = sent.message.toJSON().message.html as string
      assert.include(html, 'Golang Developer')
      assert.notInclude(html, 'Chef')
      return sent.message.hasTo(candidate.email)
    })

    assert.equal(await sendDueAlerts(), 0)
  })

  test('unverified accounts get no alert emails', async ({ assert }) => {
    mail.fake()
    const { company } = await createCompany()
    const candidate = await createUser({ verified: false })
    await JobAlert.create({ userId: candidate.id, name: 'All', query: '', frequency: 'daily' })
    await createJob(company, { publishedAt: DateTime.now().plus({ minutes: 1 }) })
    assert.equal(await sendDueAlerts(), 0)
  })

  test('the unsubscribe link needs a click, then deletes the alert', async ({ client, assert }) => {
    const candidate = await createUser()
    const alert = await JobAlert.create({
      userId: candidate.id,
      name: 'All',
      query: '',
      frequency: 'daily',
    })
    const page = await client.get(`/alerts/unsubscribe/${alert.unsubscribeToken}`).withInertia()
    page.assertInertiaPropsContains({ name: 'All' })
    assert.isNotNull(await JobAlert.find(alert.id))

    await client.post(`/alerts/unsubscribe/${alert.unsubscribeToken}`).withCsrfToken()
    assert.isNull(await JobAlert.find(alert.id))
  })

  test("nobody edits someone else's alert", async ({ client, assert }) => {
    const owner = await createUser()
    const other = await createUser()
    const alert = await JobAlert.create({
      userId: owner.id,
      name: 'A',
      query: '',
      frequency: 'daily',
    })
    const response = await client.delete(`/alerts/${alert.id}`).withCsrfToken().loginAs(other)
    response.assertStatus(404)
    assert.isNotNull(await JobAlert.find(alert.id))
  })
})

test.group('Job alerts: unsubscribe', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('an unknown token shows a calm page', async ({ client }) => {
    const page = await client.get('/alerts/unsubscribe/nothing-here').withInertia()
    page.assertStatus(200)
    page.assertInertiaPropsContains({ name: null })
  })
})
