import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import Tag from '#models/tag'
import { createCompany, createJob, createUser } from '#tests/helpers'

test.group('Public job list', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('lists published adverts only', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company, { title: 'Live' })
    await createJob(company, { title: 'Draft', status: 'draft' })
    await createJob(company, { title: 'Closed', status: 'closed' })
    await createJob(company, {
      title: 'Past its date',
      expiresAt: DateTime.now().minus({ hours: 1 }),
    })

    const response = await client.get('/jobs').withInertia()
    response.assertInertiaComponent('jobs/index')
    const props = response.inertiaProps as { jobs: Array<{ title: string }> }
    assert.deepEqual(
      props.jobs.map((job) => job.title),
      ['Live']
    )
  })

  test('hides adverts of a suspended company', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company, { title: 'Hidden' })
    company.suspendedAt = DateTime.now()
    await company.save()

    const response = await client.get('/jobs').withInertia()
    const props = response.inertiaProps as { jobs: unknown[] }
    assert.lengthOf(props.jobs, 0)
  })
})

test.group('Job page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a wrong slug redirects to the canonical address', async ({ client }) => {
    const { company } = await createCompany()
    const job = await createJob(company, { title: 'Data Engineer' })

    const response = await client.get(`/jobs/${job.id}-old-title`).redirects(0)
    response.assertStatus(301)
    response.assertHeader('location', `/jobs/${job.id}-data-engineer`)
  })

  test('a draft is a 404 for everyone but the company', async ({ client }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company, { status: 'draft' })
    const stranger = await createUser()

    const anonymous = await client.get(job.path)
    anonymous.assertStatus(404)
    const other = await client.get(job.path).loginAs(stranger)
    other.assertStatus(404)
    const preview = await client.get(job.path).withInertia().loginAs(owner)
    preview.assertStatus(200)
  })

  test('a closed advert still has its page', async ({ client }) => {
    const { company } = await createCompany()
    const job = await createJob(company, { status: 'closed' })
    const response = await client.get(job.path).withInertia()
    response.assertStatus(200)
    response.assertInertiaPropsContains({ job: { isOpen: false } })
  })

  test('the description html is the sanitised copy', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company, {
      description: 'Hello <script>alert(1)</script> **team**, this is a long enough description.',
    })
    const response = await client.get(job.path).withInertia()
    const props = response.inertiaProps as { job: { descriptionHtml: string } }
    assert.notInclude(props.job.descriptionHtml, '<script')
    assert.include(props.job.descriptionHtml, '<strong>team</strong>')
  })
})

test.group('Company page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('shows the profile and only open adverts', async ({ client, assert }) => {
    const { company } = await createCompany({ name: 'Northwind' })
    await createJob(company, { title: 'Open one' })
    await createJob(company, { title: 'Closed one', status: 'closed' })

    const response = await client.get('/companies/northwind').withInertia()
    response.assertInertiaComponent('companies/show')
    const props = response.inertiaProps as { jobs: Array<{ title: string }> }
    assert.deepEqual(
      props.jobs.map((job) => job.title),
      ['Open one']
    )
  })

  test('a suspended company has no page', async ({ client }) => {
    const { company } = await createCompany({ name: 'Gone Ltd' })
    company.suspendedAt = DateTime.now()
    await company.save()
    const response = await client.get('/companies/gone-ltd')
    response.assertStatus(404)
  })
})

test.group('Landing page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('shows the latest open adverts and a count', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company, { title: 'One' })
    await createJob(company, { title: 'Two', status: 'draft' })
    const response = await client.get('/').withInertia()
    response.assertInertiaComponent('home')
    const props = response.inertiaProps as { openJobs: number; latest: unknown[] }
    assert.equal(props.openJobs, 1)
    assert.lengthOf(props.latest, 1)
  })
})

test.group('Similar adverts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('share a tag and leave out the advert itself and closed ones', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const other = await createCompany()
    const job = await createJob(company, { title: 'Go one' })
    const match = await createJob(other.company, { title: 'Go two' })
    const closed = await createJob(other.company, { title: 'Go closed', status: 'closed' })
    await createJob(other.company, { title: 'Unrelated' })
    const [tag] = await Tag.findOrCreateMany(['Go'])
    for (const item of [job, match, closed]) await item.related('tags').attach([tag.id])

    const page = await client.get(job.path).withInertia()
    const props = page.inertiaProps as { job: { similar: Array<{ title: string }> } }
    assert.deepEqual(
      props.job.similar.map((item) => item.title),
      ['Go two']
    )
  })
})
