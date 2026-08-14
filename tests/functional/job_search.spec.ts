import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Tag from '#models/tag'
import { createCompany, createJob } from '#tests/helpers'

type Props = { jobs: Array<{ title: string }>; meta: { total: number; lastPage: number } }

async function titles(client: any, query: string) {
  const response = await client.get(`/jobs?${query}`).withInertia()
  return (response.inertiaProps as Props).jobs.map((job) => job.title)
}

test.group('Job search', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('finds words in the title and description, best match first', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company, {
      title: 'Office Manager',
      description: 'Keep our office running. Some Postgres reporting now and then would help.',
    })
    await createJob(company, {
      title: 'Postgres Database Administrator',
      description: 'Run our Postgres clusters, backups and upgrades for the whole company.',
    })
    await createJob(company, { title: 'Chef', description: 'Cook lunch for forty people a day.' })

    assert.deepEqual(await titles(client, 'q=postgres'), [
      'Postgres Database Administrator',
      'Office Manager',
    ])
  })

  test('stems words and understands quotes and minus', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company, {
      title: 'Engineering Manager',
      description: 'You will manage engineers.',
    })
    await createJob(company, {
      title: 'Product Engineer',
      description: 'Engineers who like product work.',
    })

    assert.lengthOf(await titles(client, 'q=engineering'), 2)
    assert.deepEqual(await titles(client, `q=${encodeURIComponent('"engineering manager"')}`), [
      'Engineering Manager',
    ])
    assert.deepEqual(await titles(client, `q=${encodeURIComponent('engineer -product')}`), [
      'Engineering Manager',
    ])
  })

  test('filters by remote policy, type, seniority and location', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company, { title: 'A', remotePolicy: 'remote', seniority: 'senior' })
    await createJob(company, {
      title: 'B',
      remotePolicy: 'onsite',
      seniority: 'senior',
      location: 'Porto',
    })
    await createJob(company, { title: 'C', remotePolicy: 'remote', employmentType: 'contract' })

    assert.sameMembers(await titles(client, 'remote=remote'), ['A', 'C'])
    assert.deepEqual(await titles(client, 'remote=remote&seniority=senior'), ['A'])
    assert.deepEqual(await titles(client, 'type=contract'), ['C'])
    assert.deepEqual(await titles(client, 'location=port'), ['B'])
  })

  test('a percent sign in the location is not a wildcard', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company, { title: 'Anywhere', location: 'Lyon' })
    assert.deepEqual(await titles(client, 'location=%25'), [])
  })

  test('filters by tag and by yearly salary in a currency', async ({ client, assert }) => {
    const { company } = await createCompany()
    const rust = await createJob(company, {
      title: 'Rust',
      salaryMin: 70000,
      salaryMax: 90000,
      salaryCurrency: 'EUR',
    })
    await createJob(company, {
      title: 'Low',
      salaryMin: 30000,
      salaryMax: 40000,
      salaryCurrency: 'EUR',
    })
    await createJob(company, { title: 'Pounds', salaryMin: 80000, salaryCurrency: 'GBP' })
    const [tag] = await Tag.findOrCreateMany(['Rust'])
    await rust.related('tags').attach([tag.id])

    assert.deepEqual(await titles(client, 'tag=rust'), ['Rust'])
    assert.deepEqual(await titles(client, 'salary_min=60000&currency=EUR'), ['Rust'])
    assert.deepEqual(await titles(client, 'salary_min=60000&currency=GBP'), ['Pounds'])
  })

  test('pages hold twenty results', async ({ client, assert }) => {
    const { company } = await createCompany()
    for (let i = 0; i < 23; i++) {
      await createJob(company, { title: `Job ${i}` })
    }
    const response = await client.get('/jobs?page=2').withInertia()
    const props = response.inertiaProps as Props
    assert.equal(props.meta.total, 23)
    assert.equal(props.meta.lastPage, 2)
    assert.lengthOf(props.jobs, 3)
  })

  test('nonsense in the query string still shows results', async ({ client }) => {
    const { company } = await createCompany()
    await createJob(company, { title: 'Still here' })
    const response = await client.get('/jobs?page=abc&remote[]=x&salary_min=lots').withInertia()
    response.assertStatus(200)
    response.assertInertiaPropsContains({ meta: { total: 1 } })
  })
})

test.group('Job search: stop words', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a search of stop words only shows everything', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company, { title: 'Anything' })
    assert.deepEqual(await titles(client, 'q=the'), ['Anything'])
  })
})
