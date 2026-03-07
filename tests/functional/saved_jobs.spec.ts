import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { createCompany, createJob, createUser } from '#tests/helpers'

test.group('Saved jobs', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('saving twice keeps one entry, and unsaving removes it', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()

    await client.post(`${job.path}/save`).withCsrfToken().loginAs(candidate)
    await client.post(`${job.path}/save`).withCsrfToken().loginAs(candidate)
    const rows = await db.from('saved_jobs').where('user_id', candidate.id)
    assert.lengthOf(rows, 1)

    const page = await client.get('/saved').withInertia().loginAs(candidate)
    assert.lengthOf((page.inertiaProps as { jobs: unknown[] }).jobs, 1)

    await client.delete(`${job.path}/save`).withCsrfToken().loginAs(candidate)
    assert.lengthOf(await db.from('saved_jobs').where('user_id', candidate.id), 0)
  })

  test('drafts cannot be saved', async ({ client, assert }) => {
    const { company } = await createCompany()
    const draft = await createJob(company, { status: 'draft' })
    const candidate = await createUser()
    const response = await client.post(`${draft.path}/save`).withCsrfToken().loginAs(candidate)
    response.assertStatus(404)
    assert.lengthOf(await db.from('saved_jobs'), 0)
  })

  test('the job page says whether it is saved', async ({ client }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    await client.post(`${job.path}/save`).withCsrfToken().loginAs(candidate)
    const page = await client.get(job.path).withInertia().loginAs(candidate)
    page.assertInertiaPropsContains({ job: { saved: true, applicationId: null } })
  })
})
