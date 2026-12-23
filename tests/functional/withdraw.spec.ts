import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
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

/** Needs two connections that see each other's commits, so it cleans up after itself. */
test.group('Withdrawing: at the same time', () => {
  test('a hire that is under way is not overwritten', async ({ client, assert, cleanup }) => {
    mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    const application = await createApplication(job, candidate, 'offer')
    cleanup(async () => {
      mail.restore()
      await company.delete()
      await owner.delete()
      await candidate.delete()
    })

    const hire = await db.transaction()
    await hire.from('applications').where('id', application.id).update({ status: 'hired' })
    const withdrawal = client
      .post(`/applications/${application.id}/withdraw`)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
      .then((response) => response)
    // Until it waits for the hire. By then it has read the old status.
    for (let waiting = false; !waiting;) {
      const { rows } = await db.rawQuery(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`
      )
      waiting = rows.length > 0
    }
    await hire.commit()

    const response = await withdrawal
    response.assertFlashMessage('error', 'This application cannot be withdrawn any more.')
    await application.refresh()
    assert.equal(application.status, 'hired')
    assert.isNull(application.withdrawnAt)
    assert.isNull(await ApplicationStatusChange.findBy('application_id', application.id))
  })
})
