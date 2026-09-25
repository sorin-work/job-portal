import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import JobReport from '#models/job_report'
import { createCompany, createJob, createUser } from '#tests/helpers'

test.group('Reporting adverts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a signed-in user reports an advert, once while it is open', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const user = await createUser()

    await client
      .post(`${job.path}/report`)
      .form({ reason: 'scam', details: 'Asks for a fee.' })
      .withCsrfToken()
      .loginAs(user)
    await client
      .post(`${job.path}/report`)
      .form({ reason: 'misleading' })
      .withCsrfToken()
      .loginAs(user)

    const reports = await JobReport.query().where('job_id', job.id)
    assert.lengthOf(reports, 1)
    assert.equal(reports[0].reason, 'misleading')
  })

  test('signed-out visitors and unknown reasons are refused', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const user = await createUser()

    await client.post(`${job.path}/report`).form({ reason: 'scam' }).withCsrfToken()
    await client
      .post(`${job.path}/report`)
      .form({ reason: 'i-just-dont-like-it' })
      .withCsrfToken()
      .loginAs(user)
    assert.lengthOf(await JobReport.all(), 0)
  })
})

test.group('Reporting own adverts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test("a member cannot report their own company's advert", async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await client.post(`${job.path}/report`).form({ reason: 'scam' }).withCsrfToken().loginAs(owner)
    assert.lengthOf(await JobReport.all(), 0)
  })
})
