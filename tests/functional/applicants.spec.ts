import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import app from '@adonisjs/core/services/app'
import { storageRoot } from '#services/cv_storage'
import { cvUrl } from '#services/cv_links'
import { addMember, createApplication, createCompany, createJob, createUser } from '#tests/helpers'

test.group('Applicants', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a member lists the applicants of an advert by stage', async ({ client, assert }) => {
    const { company } = await createCompany()
    const member = await addMember(company)
    const job = await createJob(company)
    await createApplication(job)
    await createApplication(job, undefined, 'interview')

    const all = await client
      .get(`/employer/jobs/${job.id}/applicants`)
      .withInertia()
      .loginAs(member)
    all.assertInertiaPropsContains({ counts: { new: 1, interview: 1 } })
    const interviews = await client
      .get(`/employer/jobs/${job.id}/applicants?stage=interview`)
      .withInertia()
      .loginAs(member)
    assert.lengthOf((interviews.inertiaProps as { applications: unknown[] }).applications, 1)
  })

  test("another company's applicants are not found", async ({ client }) => {
    const mine = await createCompany()
    const theirs = await createCompany()
    const job = await createJob(theirs.company)
    const application = await createApplication(job)

    const list = await client.get(`/employer/jobs/${job.id}/applicants`).loginAs(mine.owner)
    list.assertStatus(404)
    const detail = await client.get(`/employer/applications/${application.id}`).loginAs(mine.owner)
    detail.assertStatus(404)
  })

  test('candidates cannot open the employer pages', async ({ client }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    const application = await createApplication(job, candidate)
    const response = await client.get(`/employer/applications/${application.id}`).loginAs(candidate)
    response.assertStatus(403)
  })

  test('the cv link of an application works for the company and the candidate only', async ({
    client,
  }) => {
    const { company, owner } = await createCompany()
    const other = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    const application = await createApplication(job, candidate)
    application.cvPath = 'cvs/00000000-0000-4000-8000-000000000001.pdf'
    application.cvName = 'cv.pdf'
    await application.save()
    await mkdir(join(storageRoot(), 'cvs'), { recursive: true })
    await copyFile(app.makePath('tests/fixtures/cv.pdf'), join(storageRoot(), application.cvPath))
    const url = cvUrl('application', application.id)

    const stranger = await client.get(url).loginAs(other.owner)
    stranger.assertStatus(404)
    const member = await client.get(url).loginAs(owner)
    member.assertStatus(200)
    const own = await client.get(url).loginAs(candidate)
    own.assertStatus(200)
  })
})

test.group('Applicant search', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('finds applicants by part of the name', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await createApplication(job, await createUser({ fullName: 'Maria Lopez' }))
    await createApplication(job, await createUser({ fullName: 'Tom Berg' }))
    const response = await client
      .get(`/employer/jobs/${job.id}/applicants?q=lop`)
      .withInertia()
      .loginAs(owner)
    const props = response.inertiaProps as { applications: Array<{ name: string }> }
    assert.deepEqual(
      props.applications.map((a) => a.name),
      ['Maria Lopez']
    )
  })
})

test.group('Applicants CSV', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('the company downloads its applicants, others get a 404', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const other = await createCompany()
    const job = await createJob(company, { title: 'Sales Lead' })
    await createApplication(job, await createUser({ fullName: '=cmd' }))

    const response = await client.get(`/employer/jobs/${job.id}/applicants.csv`).loginAs(owner)
    response.assertStatus(200)
    response.assertHeader('content-type', 'text/csv; charset=utf-8')
    assert.include(response.text(), "'=cmd")
    assert.notInclude(response.text(), 'Hello, I would like this job.')

    const stranger = await client
      .get(`/employer/jobs/${job.id}/applicants.csv`)
      .loginAs(other.owner)
    stranger.assertStatus(404)
  })
})
