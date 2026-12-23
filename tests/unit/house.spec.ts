import { test } from '@japa/runner'
import { gapsInAdvert } from '#domain/advert_gaps'
import { AUDIT_ACTIONS, adminHat } from '#domain/audit'
import { cleanClient, clientLine, companyWithClient } from '#domain/house'
import { jobPostingJsonLd, type JobPostingInput } from '#domain/seo'

test.group('The client line', () => {
  test('the "for" people type is not shown twice', ({ assert }) => {
    for (const typed of [
      'a logistics company in Rotterdam',
      'for a logistics company in Rotterdam',
      '  For  a logistics\ncompany in Rotterdam ',
    ]) {
      assert.equal(clientLine(cleanClient(typed)), 'for a logistics company in Rotterdam')
    }
    assert.equal(cleanClient('Fortune Shipping Inc.'), 'Fortune Shipping Inc.')
  })

  test('nothing typed is no client', ({ assert }) => {
    for (const typed of [undefined, null, '', '   ', 'for', ' For ']) {
      assert.isNull(cleanClient(typed))
    }
    assert.isNull(clientLine(null))
    assert.equal(companyWithClient('Our Board', null), 'Our Board')
    assert.equal(companyWithClient('Our Board', 'a bakery'), 'Our Board, for a bakery')
  })

  test('a gap in it keeps the advert from being published', ({ assert }) => {
    const advert = { title: 'Planner', description: 'Plan the shifts.' }
    assert.deepEqual(gapsInAdvert({ ...advert, client: 'a bakery in [city]' }), ['[city]'])
  })

  test('structured data describes the client and names the company as the organisation', ({
    assert,
  }) => {
    const job: JobPostingInput = {
      title: 'Planner',
      descriptionHtml: '<p>Plan</p>',
      url: 'https://jobs.example/jobs/1-planner',
      publishedAt: null,
      expiresAt: null,
      employmentType: 'full_time',
      remotePolicy: 'onsite',
      location: null,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryPeriod: null,
      client: 'a bakery',
      company: { name: 'Our Board', url: 'https://jobs.example/companies/our', website: null },
    }
    const data = jobPostingJsonLd(job) as any
    assert.equal(data.hiringOrganization.name, 'Our Board')
    assert.equal(data.disambiguatingDescription, 'for a bakery')
    assert.notProperty(jobPostingJsonLd({ ...job, client: null }), 'disambiguatingDescription')
  })
})

test.group('What an admin did as what', () => {
  test('the name of the action decides, and only for admins', ({ assert }) => {
    assert.equal(adminHat('admin.job_hide', 'admin'), 'moderation')
    assert.equal(adminHat('job.publish', 'admin'), 'hiring')
    assert.isNull(adminHat('job.publish', 'employer'))
    assert.isNull(adminHat('job.publish', null))
  })

  test('nothing a company does has a name that starts with "admin."', ({ assert }) => {
    const areas = new Set(Object.keys(AUDIT_ACTIONS).map((action) => action.split('.')[0]))
    assert.sameMembers(
      [...areas],
      [
        'job',
        'application',
        'interview',
        'talent',
        'company',
        'member',
        'account',
        'exercise',
        'video',
        'referral',
        'project',
        'offer',
        'talk',
        'work',
        'admin',
      ]
    )
  })
})
