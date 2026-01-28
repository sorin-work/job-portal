import { test } from '@japa/runner'
import { jobPostingJsonLd, safeJsonLd, type JobPostingInput } from '#domain/seo'

const job: JobPostingInput = {
  title: 'Go Developer',
  descriptionHtml: '<p>Build things</p>',
  url: 'https://jobs.example/jobs/1-go-developer',
  publishedAt: '2026-01-20T10:00:00.000+00:00',
  expiresAt: '2026-02-19T10:00:00.000+00:00',
  employmentType: 'contract',
  remotePolicy: 'remote',
  location: 'Bucharest',
  salaryMin: 50000,
  salaryMax: null,
  salaryCurrency: 'EUR',
  salaryPeriod: 'year',
  company: { name: 'Acme', url: 'https://jobs.example/companies/acme', website: null },
}

test.group('jobPostingJsonLd', () => {
  test('maps the advert onto schema.org fields', ({ assert }) => {
    const data = jobPostingJsonLd(job) as any
    assert.equal(data['@type'], 'JobPosting')
    assert.equal(data.employmentType, 'CONTRACTOR')
    assert.equal(data.datePosted, '2026-01-20')
    assert.equal(data.jobLocationType, 'TELECOMMUTE')
    assert.equal(data.jobLocation.address.addressLocality, 'Bucharest')
    assert.deepEqual(data.baseSalary.value, {
      '@type': 'QuantitativeValue',
      'unitText': 'YEAR',
      'minValue': 50000,
    })
    assert.equal(data.hiringOrganization.sameAs, 'https://jobs.example/companies/acme')
  })

  test('leaves out salary and location when the advert has none', ({ assert }) => {
    const data = jobPostingJsonLd({
      ...job,
      location: null,
      remotePolicy: 'onsite',
      salaryMin: null,
      salaryCurrency: null,
    })
    assert.notProperty(data, 'baseSalary')
    assert.notProperty(data, 'jobLocation')
    assert.notProperty(data, 'jobLocationType')
  })
})

test.group('safeJsonLd', () => {
  test('cannot close the script tag', ({ assert }) => {
    const json = safeJsonLd({ description: '</script><script>alert(1)</script>' })
    assert.notInclude(json, '</script>')
    assert.deepEqual(JSON.parse(json), { description: '</script><script>alert(1)</script>' })
  })
})
