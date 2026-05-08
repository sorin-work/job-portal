import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import AuditLog from '#models/audit_log'
import { createApplication, createCompany, createJob, createUser } from '#tests/helpers'

test.group('Audit log', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('employer actions are recorded with the actor and the company', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company, { status: 'draft' })
    await client.post(`/employer/jobs/${job.id}/publish`).withCsrfToken().loginAs(owner)
    const application = await createApplication(job)
    await client
      .post(`/employer/applications/${application.id}/status`)
      .form({ status: 'reviewing' })
      .withCsrfToken()
      .loginAs(owner)

    const entries = await AuditLog.query().where('company_id', company.id).orderBy('id')
    assert.deepEqual(
      entries.map((entry) => entry.action),
      ['job.publish', 'application.move']
    )
    assert.equal(entries[0].actorEmail, owner.email)
    assert.deepEqual(entries[1].meta, { job: job.id, from: 'new', to: 'reviewing' })
  })

  test('notes are recorded without their text', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const application = await createApplication(job)
    await client
      .post(`/employer/applications/${application.id}/notes`)
      .form({ body: 'Private opinion about the candidate' })
      .withCsrfToken()
      .loginAs(owner)
    const entry = await AuditLog.findByOrFail('action', 'application.note')
    assert.notInclude(JSON.stringify(entry.meta), 'Private opinion')
  })

  test('a company sees only its own activity, admins see everything', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const mine = await createCompany()
    const theirs = await createCompany()
    const admin = await createUser({ role: 'admin' })
    const job = await createJob(theirs.company, { status: 'draft' })
    await client.post(`/employer/jobs/${job.id}/publish`).withCsrfToken().loginAs(theirs.owner)
    await client
      .post(`/admin/companies/${theirs.company.id}/suspend`)
      .form({ reason: 'Testing' })
      .withCsrfToken()
      .loginAs(admin)

    const own = await client.get('/employer/activity').withInertia().loginAs(mine.owner)
    assert.lengthOf((own.inertiaProps as { entries: unknown[] }).entries, 0)
    const other = await client.get('/employer/activity').withInertia().loginAs(theirs.owner)
    assert.lengthOf((other.inertiaProps as { entries: unknown[] }).entries, 2)

    const all = await client
      .get('/admin/audit?action=admin.company_suspend')
      .withInertia()
      .loginAs(admin)
    assert.lengthOf((all.inertiaProps as { entries: unknown[] }).entries, 1)
  })
})
