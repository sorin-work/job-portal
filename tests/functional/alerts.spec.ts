import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import JobAlert from '#models/job_alert'
import JobAlertDigest from '#mails/job_alert_digest'
import { dueAlerts, sendDueAlerts } from '#services/alert_service'
import { isDue, type AlertFrequency } from '#domain/alerts'
import type User from '#models/user'
import { createCompany, createJob, createUser, removeCommitted } from '#tests/helpers'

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

/** Many alerts for one person; the limit of ten is one of the page. */
async function alertsOf(
  user: User,
  lastSent: Array<DateTime | null>,
  more: Partial<JobAlert> = {}
) {
  return JobAlert.createMany(
    lastSent.map((lastSentAt) => ({
      userId: user.id,
      name: 'Anything',
      query: '',
      frequency: 'daily' as AlertFrequency,
      lastSentAt,
      ...more,
    }))
  )
}

test.group('Job alerts: which are due', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('the database and isDue() agree', async ({ assert }) => {
    const candidate = await createUser()
    const instants = [
      '2026-04-10T08:00:00Z',
      '2026-04-10T00:00:00Z',
      '2026-04-10T23:59:59.999Z',
      // Around the hours that Europe and the United States skip and have twice.
      '2026-03-29T01:30:00Z',
      '2026-03-30T00:30:00Z',
      '2026-10-25T01:30:00Z',
      '2026-10-26T00:30:00Z',
      '2026-03-08T07:30:00Z',
      '2026-11-02T06:30:00Z',
    ].map((iso) => DateTime.fromISO(iso, { zone: 'utc' }))
    const slack = { daily: 23, weekly: 7 * 24 - 1 }

    for (const now of instants) {
      const lastSent = [
        null,
        now,
        now.plus({ days: 1 }),
        ...[...Object.values(slack), 22, 24, 25, 7 * 24, 7 * 24 + 1].flatMap((hours) =>
          [-1, 0, 1].map((milliseconds) => now.minus({ hours }).plus({ milliseconds }))
        ),
      ]
      const alerts = [
        ...(await alertsOf(candidate, lastSent)),
        ...(await alertsOf(candidate, lastSent, { frequency: 'weekly' })),
      ]
      const expected = alerts.filter((alert) => isDue(alert.frequency, alert.lastSentAt, now))
      const found = await dueAlerts(now)
      assert.deepEqual(
        found.map(({ id }) => id),
        expected.map(({ id }) => id),
        now.toISO()!
      )
      // Exactly on the border counts, a millisecond later does not.
      for (const [frequency, hours] of Object.entries(slack)) {
        const border = found.filter(
          (alert) => alert.frequency === frequency && +alert.lastSentAt! === +now.minus({ hours })
        )
        assert.lengthOf(border, 1)
      }
      await JobAlert.query().delete()
    }
  })

  test('250 alerts are read in two batches, and all of them are done', async ({ assert }) => {
    const { mails } = mail.fake()
    const { company } = await createCompany()
    const candidate = await createUser()
    const now = DateTime.now()
    await createJob(company, { publishedAt: now.minus({ hours: 2 }) })
    await alertsOf(candidate, Array(250).fill(now.minus({ days: 2 })))

    const first = await dueAlerts(now)
    assert.lengthOf(first, 200)
    assert.lengthOf(await dueAlerts(now, first.at(-1)!.id), 50)
    assert.equal(await sendDueAlerts(now), 250)
    mails.assertQueuedCount(250)
    assert.lengthOf(await dueAlerts(now), 0)
  }).timeout(60_000)

  test('an advert put up during the round is in the next email only', async ({ assert }) => {
    mail.fake()
    const { company } = await createCompany()
    const candidate = await createUser()
    const now = DateTime.now().minus({ minutes: 5 })
    await alertsOf(candidate, [now.minus({ days: 1 })])
    await createJob(company, { publishedAt: now.plus({ minutes: 1 }) })
    assert.equal(await sendDueAlerts(now), 0)
    assert.equal(await sendDueAlerts(now.plus({ days: 1 })), 1)
  })

  test('stops when it is told to, and what is left stays due', async ({ assert }) => {
    mail.fake()
    const candidate = await createUser()
    await alertsOf(candidate, [null, null])
    assert.equal(await sendDueAlerts(DateTime.now(), AbortSignal.abort()), 0)
    assert.lengthOf(await dueAlerts(DateTime.now()), 2)
  })
})

/** These commit: an error of the database would end a transaction around the test. */
test.group('Job alerts: one that fails', (group) => {
  group.each.teardown(() => mail.restore())

  test('holds up neither its batch nor the next round', async ({ assert }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany()
    const candidate = await createUser()
    try {
      const now = DateTime.now()
      const last = now.minus({ days: 2 })
      await createJob(company, { title: 'Glazier', publishedAt: now.minus({ hours: 2 }) })
      // PostgreSQL refuses a text with a zero byte in it.
      const [broken] = await alertsOf(candidate, [last], { query: 'q=%00' })
      const [fine] = await alertsOf(candidate, [last], { query: 'q=glazier' })

      assert.equal(await sendDueAlerts(now), 1)
      mails.assertQueuedCount(1)
      const left = await dueAlerts(now)
      assert.deepEqual(
        left.map(({ id }) => id),
        [broken.id]
      )

      await JobAlert.query().where('id', fine.id).update({ last_sent_at: last.toJSDate() })
      assert.equal(await sendDueAlerts(now), 1)
    } finally {
      await removeCommitted([company], [owner, candidate])
    }
  })
})
