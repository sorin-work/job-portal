import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import ApplicationStatusChange from '#models/application_status_change'
import ApplicationStatusNotification from '#mails/application_status_notification'
import { addMember, createApplication, createCompany, createJob } from '#tests/helpers'

test.group('Pipeline', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('moves are recorded with who made them', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company } = await createCompany()
    const member = await addMember(company)
    const job = await createJob(company)
    const application = await createApplication(job)

    await client
      .post(`/employer/applications/${application.id}/status`)
      .form({ status: 'reviewing' })
      .withCsrfToken()
      .loginAs(member)
    await application.refresh()
    assert.equal(application.status, 'reviewing')
    mails.assertNoneQueued()

    await client
      .post(`/employer/applications/${application.id}/status`)
      .form({ status: 'interview' })
      .withCsrfToken()
      .loginAs(member)

    const history = await ApplicationStatusChange.query()
      .where('application_id', application.id)
      .orderBy('id')
    assert.deepEqual(
      history.map((change) => [change.fromStatus, change.toStatus, change.changedById]),
      [
        ['new', 'reviewing', member.id],
        ['reviewing', 'interview', member.id],
      ]
    )
    mails.assertQueued(ApplicationStatusNotification, (sent) =>
      sent.message.hasTo(application.candidateEmail!)
    )
  })

  test('a move the pipeline does not allow is refused', async ({ client, assert }) => {
    mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const application = await createApplication(job, undefined, 'interview')

    await client
      .post(`/employer/applications/${application.id}/status`)
      .form({ status: 'hired' })
      .withCsrfToken()
      .loginAs(owner)
    await client
      .post(`/employer/applications/${application.id}/status`)
      .form({ status: 'banana' })
      .withCsrfToken()
      .loginAs(owner)

    await application.refresh()
    assert.equal(application.status, 'interview')
  })

  test('a withdrawn application stays withdrawn', async ({ client, assert }) => {
    mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const application = await createApplication(job, undefined, 'withdrawn')
    await client
      .post(`/employer/applications/${application.id}/status`)
      .form({ status: 'reviewing' })
      .withCsrfToken()
      .loginAs(owner)
    await application.refresh()
    assert.equal(application.status, 'withdrawn')
  })

  test('another company cannot move the applicant', async ({ client, assert }) => {
    mail.fake()
    const mine = await createCompany()
    const theirs = await createCompany()
    const job = await createJob(theirs.company)
    const application = await createApplication(job)
    const response = await client
      .post(`/employer/applications/${application.id}/status`)
      .form({ status: 'rejected' })
      .withCsrfToken()
      .loginAs(mine.owner)
    response.assertStatus(404)
    await application.refresh()
    assert.equal(application.status, 'new')
  })

  test('the rejection email says no politely', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany({ name: 'Polite Co' })
    const job = await createJob(company, { title: 'Baker' })
    const application = await createApplication(job)
    await client
      .post(`/employer/applications/${application.id}/status`)
      .form({ status: 'rejected' })
      .withCsrfToken()
      .loginAs(owner)

    mails.assertQueued(ApplicationStatusNotification, (sent) => {
      const html = sent.message.toJSON().message.html as string
      assert.include(html, 'decided not to take')
      return sent.subject === 'Your application for Baker at Polite Co'
    })
  })
})
