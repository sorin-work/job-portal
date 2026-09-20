import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import ApplicationStatusChange from '#models/application_status_change'
import mail from '@adonisjs/mail/services/main'
import ApplicationWithdrawnNotification from '#mails/application_withdrawn_notification'
import { createApplication, createCompany, createJob, createUser } from '#tests/helpers'

test.group('Candidate application page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('a candidate withdraws and the history says so', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    const application = await createApplication(job, candidate, 'interview')

    await client.post(`/applications/${application.id}/withdraw`).withCsrfToken().loginAs(candidate)
    await application.refresh()
    assert.equal(application.status, 'withdrawn')
    assert.isNotNull(application.withdrawnAt)
    const change = await ApplicationStatusChange.findByOrFail('application_id', application.id)
    assert.equal(change.fromStatus, 'interview')
    mails.assertQueued(ApplicationWithdrawnNotification, (sent) => sent.message.hasTo(owner.email))
  })

  test('a decided application cannot be withdrawn', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    const application = await createApplication(job, candidate, 'hired')
    await client.post(`/applications/${application.id}/withdraw`).withCsrfToken().loginAs(candidate)
    await application.refresh()
    assert.equal(application.status, 'hired')
  })

  test("someone else's application is not found", async ({ client }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const application = await createApplication(job)
    const other = await createUser()
    const page = await client.get(`/applications/${application.id}`).loginAs(other)
    page.assertStatus(404)
    const withdraw = await client
      .post(`/applications/${application.id}/withdraw`)
      .withCsrfToken()
      .loginAs(other)
    withdraw.assertStatus(404)
  })

  test('the candidate does not see the internal reviewing step', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    const application = await createApplication(job, candidate, 'interview')
    await ApplicationStatusChange.createMany([
      { applicationId: application.id, fromStatus: 'new', toStatus: 'reviewing' },
      { applicationId: application.id, fromStatus: 'reviewing', toStatus: 'interview' },
    ])
    const page = await client
      .get(`/applications/${application.id}`)
      .withInertia()
      .loginAs(candidate)
    const props = page.inertiaProps as { application: { history: Array<{ label: string }> } }
    assert.deepEqual(
      props.application.history.map((step) => step.label),
      ['Interview']
    )
  })
})
