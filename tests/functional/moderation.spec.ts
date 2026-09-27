import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import JobReport from '#models/job_report'
import ModerationNotification from '#mails/moderation_notification'
import { createCompany, createJob, createUser } from '#tests/helpers'

test.group('Moderation', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('only admins see the moderation pages', async ({ client }) => {
    const admin = await createUser({ role: 'admin' })
    const { owner } = await createCompany()
    const candidate = await createUser()

    const ok = await client.get('/admin/reports').withInertia().loginAs(admin)
    ok.assertStatus(200)
    for (const user of [owner, candidate]) {
      const response = await client.get('/admin/reports').loginAs(user)
      response.assertStatus(404)
    }
  })

  test('hiding an advert removes it from search, closes its reports and tells the owners', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const admin = await createUser({ role: 'admin' })
    const { company, owner } = await createCompany()
    const job = await createJob(company, { title: 'Too good to be true' })
    const reporter = await createUser()
    await JobReport.create({
      jobId: job.id,
      reporterId: reporter.id,
      reason: 'scam',
      status: 'open',
    })

    await client
      .post(`/admin/jobs/${job.id}/hide`)
      .form({ reason: 'Asks candidates to pay for training.' })
      .withCsrfToken()
      .loginAs(admin)

    await job.refresh()
    assert.isNotNull(job.hiddenAt)
    const report = await JobReport.findByOrFail('job_id', job.id)
    assert.equal(report.status, 'actioned')
    mails.assertQueued(ModerationNotification, (sent) => sent.message.hasTo(owner.email))

    const search = await client.get('/jobs').withInertia()
    assert.lengthOf((search.inertiaProps as { jobs: unknown[] }).jobs, 0)
    const page = await client.get(job.path)
    page.assertStatus(404)
    const preview = await client.get(job.path).withInertia().loginAs(owner)
    preview.assertInertiaPropsContains({ job: { hidden: true } })
  })

  test('a suspended company cannot publish', async ({ client, assert }) => {
    mail.fake()
    const admin = await createUser({ role: 'admin' })
    const { company, owner } = await createCompany()
    const draft = await createJob(company, { status: 'draft' })

    await client
      .post(`/admin/companies/${company.id}/suspend`)
      .form({ reason: 'Fake company' })
      .withCsrfToken()
      .loginAs(admin)
    await client.post(`/employer/jobs/${draft.id}/publish`).withCsrfToken().loginAs(owner)

    await draft.refresh()
    assert.equal(draft.status, 'draft')
    await company.refresh()
    assert.equal(company.suspendedReason, 'Fake company')
  })

  test('a moderation action needs a reason', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const { company } = await createCompany()
    const job = await createJob(company)
    await client
      .post(`/admin/jobs/${job.id}/hide`)
      .form({ reason: '' })
      .withCsrfToken()
      .loginAs(admin)
    await job.refresh()
    assert.isNull(job.hiddenAt)
  })
})

test.group('Private areas', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('employer and admin pages ask not to be indexed', async ({ client }) => {
    const { owner } = await createCompany()
    const admin = await createUser({ role: 'admin' })
    const employer = await client.get('/employer').loginAs(owner)
    employer.assertHeader('x-robots-tag', 'noindex, nofollow')
    const moderation = await client.get('/admin/reports').loginAs(admin)
    moderation.assertHeader('x-robots-tag', 'noindex, nofollow')
  })
})

test.group('Accounts list', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('admins search accounts by name or email', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    await createUser({ fullName: 'Findable Person', email: 'findable@example.com' })
    const response = await client.get('/admin/users?q=findable').withInertia().loginAs(admin)
    const props = response.inertiaProps as { users: Array<{ email: string }> }
    assert.deepEqual(
      props.users.map((u) => u.email),
      ['findable@example.com']
    )
  })
})
