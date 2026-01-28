import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { createCompany, createJob } from '#tests/helpers'

test.group('Server-rendered meta tags', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a job page has a title, description, canonical link and JobPosting data', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany({ name: 'Bright Labs' })
    const job = await createJob(company, {
      title: 'QA Engineer',
      description: 'Test our apps by hand and with code. </script><script>alert(1)</script>',
      salaryMin: 40000,
      salaryMax: 50000,
      salaryCurrency: 'EUR',
    })

    const response = await client.get(job.path)
    response.assertStatus(200)
    const html = response.text()
    assert.include(html, '<title inertia>QA Engineer at Bright Labs - job-portal</title>')
    assert.match(html, /<meta name="description" content="Bright Labs · Berlin · €40,000/)
    assert.include(html, `<link rel="canonical" href="http://localhost:3333${job.path}">`)
    assert.include(html, '<meta name="robots" content="index, follow">')

    const jsonLd = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]
    const data = JSON.parse(jsonLd)
    assert.equal(data['@type'], 'JobPosting')
    assert.equal(data.hiringOrganization.name, 'Bright Labs')
    assert.notInclude(jsonLd, '</script>')
  })

  test('a closed advert asks not to be indexed and has no JobPosting', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await createJob(company, { status: 'closed' })
    const response = await client.get(job.path)
    const html = response.text()
    assert.include(html, '<meta name="robots" content="noindex, follow">')
    assert.notInclude(html, 'application/ld+json')
  })

  test('filtered lists are not indexed', async ({ client, assert }) => {
    const plain = await client.get('/jobs')
    const filtered = await client.get('/jobs?q=go')
    assert.include(plain.text(), 'content="index, follow"')
    assert.include(filtered.text(), 'content="noindex, follow"')
  })
})
