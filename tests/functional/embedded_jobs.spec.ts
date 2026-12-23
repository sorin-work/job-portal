import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import router from '@adonisjs/core/services/router'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import Application from '#models/application'
import Company from '#models/company'
import type Job from '#models/job'
import type User from '#models/user'
import { MAX_LISTED, companyRef } from '#domain/embedded_jobs'
import { deleteAccount } from '#services/account_deletion'
import { addMember, createApplication, createCompany, createJob, createUser } from '#tests/helpers'

const frameOf = (company: Company) => `/embed/${companyRef(company)}`
const jsonOf = (company: Company) => `${frameOf(company)}/jobs.json`

const cvFile = app.makePath('tests/fixtures', 'cv.pdf')

async function textOf(client: ApiClient, path: string) {
  const response = await client.get(path)
  return response.text()
}

async function bodyOf(client: ApiClient, path: string) {
  const response = await client.get(path)
  return response.body()
}

async function jobsOf(client: ApiClient, path: string) {
  const { jobs } = await bodyOf(client, path)
  return jobs
}

function apply(client: ApiClient, job: Job, user: User, fields: Record<string, string> = {}) {
  const request = client
    .post(`${job.path}/apply`)
    .loginAs(user)
    .withCsrfToken()
    .file('cv', cvFile)
    .redirects(0)
  for (const [name, value] of Object.entries(fields)) request.field(name, value)
  return request
}

test.group('Open jobs on the company’s own site', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('lists what is open, the newest first, with links that open in the top window', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany({ name: 'Bright Labs' })
    const { company: other } = await createCompany()
    const old = await createJob(company, {
      title: 'Baker <b>& Co</b>',
      publishedAt: DateTime.now().minus({ days: 5 }),
      salaryMin: 40000,
      salaryMax: 50000,
      salaryCurrency: 'EUR',
    })
    const recent = await createJob(company, { title: 'Miller' })
    await createJob(other, { title: 'Somebody else' })

    const response = await client.get(frameOf(company))
    response.assertStatus(200)
    const html = response.text()
    assert.isBelow(html.indexOf('Miller'), html.indexOf('Baker'))
    assert.include(html, 'Baker &lt;b&gt;&amp; Co&lt;/b&gt;')
    assert.include(html, `href="http://localhost:3333${recent.path}?via=site" target="_top"`)
    assert.include(html, `${old.path}?via=site`)
    assert.include(html, 'Berlin · Hybrid · Full time · Mid level')
    assert.include(html, '€40,000')
    assert.notInclude(html, 'Somebody else')
    assert.lengthOf(html.match(/<a /g)!, html.match(/target="_top"/g)!.length)
    assert.include(html, 'class="light"')
    assert.include(await textOf(client, `${frameOf(company)}?theme=dark`), 'class="dark"')
  })

  test('{$i}: an advert that is not public is not there', async ({ client, assert }, change) => {
    const { company } = await createCompany()
    await createJob(company, { title: 'Stays here' })
    const job = await createJob(company, { title: 'Goes away' })
    assert.include(await textOf(client, frameOf(company)), 'Goes away')

    await job.merge(change as Partial<Job>).save()
    const html = await textOf(client, frameOf(company))
    assert.include(html, 'Stays here')
    assert.notInclude(html, 'Goes away')
    const { jobs, total } = await bodyOf(client, jsonOf(company))
    assert.deepEqual([jobs.length, total], [1, 1])
    assert.equal(jobs[0].title, 'Stays here')
  }).with([
    { hiddenAt: DateTime.now(), hiddenReason: 'Looks like fraud' },
    { expiresAt: DateTime.now().minus({ minutes: 1 }) },
    { status: 'expired' },
    { status: 'closed' },
    { status: 'draft' },
  ] as Array<Partial<Job>>)

  test('a suspended company looks like one without open adverts', async ({ client, assert }) => {
    const { company } = await createCompany({ name: 'Shady Ltd' })
    const { company: empty } = await createCompany()
    await createJob(company)
    await company.merge({ suspendedAt: DateTime.now(), suspendedReason: 'Fraud' }).save()

    const page = await client.get(frameOf(company))
    page.assertStatus(200)
    assert.include(page.text(), 'There are no open jobs at the moment.')
    assert.equal(page.text(), await textOf(client, frameOf(empty)))
    assert.deepEqual(await bodyOf(client, jsonOf(company)), { jobs: [], total: 0 })
  })

  test('the code still works when the slug of the company has changed', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany({ name: 'Old Name' })
    await createJob(company, { title: 'Baker' })
    const [page, json] = [frameOf(company), jsonOf(company)]
    await company.merge({ slug: 'new-name' }).save()
    assert.include(await textOf(client, page), 'Baker')
    assert.lengthOf(await jobsOf(client, json), 1)
  })

  test('a company that does not exist is a 404 in plain words', async ({ client, assert }) => {
    for (const path of ['/embed/999999999-x', '/embed/acme', '/embed/999999999/jobs.json']) {
      const response = await client.get(path)
      response.assertStatus(404)
      assert.include(response.header('content-type'), 'text/plain')
      assert.equal(response.header('access-control-allow-origin'), '*')
      assert.equal(response.header('cache-control'), 'no-store')
    }
    const nothing = await client.get('/embed/1/nothing')
    nothing.assertStatus(404)
    const posted = await client.post('/embed/1')
    posted.assertStatus(404)
  })

  test('the house company shows for whom an advert is', async ({ client, assert }) => {
    const { company } = await createCompany({ name: 'The Board' })
    await company.merge({ isHouse: true }).save()
    const job = await createJob(company, { title: 'Shift Planner' })
    await job.merge({ client: 'a <logistics> company' }).save()

    assert.include(await textOf(client, frameOf(company)), 'for a &lt;logistics&gt; company')
    const [listed] = await jobsOf(client, jsonOf(company))
    assert.equal(listed.company, 'The Board')
    assert.equal(listed.client, 'a <logistics> company')
  })

  test('the JSON has these fields, for any site and without cookies', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany({ name: 'Bright Labs' })
    const job = await createJob(company, { salaryMin: 40000, salaryCurrency: 'EUR' })
    const response = await client.get(jsonOf(company)).header('origin', 'https://bright.example')
    response.assertStatus(200)
    assert.equal(response.header('access-control-allow-origin'), '*')
    assert.isUndefined(response.header('access-control-allow-credentials'))
    assert.equal(response.header('cache-control'), 'public, max-age=60')
    // Everybody reads these on the page of the advert. Think before adding one.
    assert.deepEqual(response.body(), {
      jobs: [
        {
          id: job.id,
          title: 'Backend Developer',
          url: `http://localhost:3333${job.path}?via=site`,
          company: 'Bright Labs',
          client: null,
          location: 'Berlin',
          workplace: 'hybrid',
          employment_type: 'full_time',
          level: 'mid',
          salary: { min: 40000, max: null, currency: 'EUR', per: 'year' },
          skills: [],
          published_at: job.publishedAt!.toUTC().toISO(),
          ends_at: job.expiresAt!.toUTC().toISO(),
        },
      ],
      total: 1,
    })
  })

  test('other sites can read nothing else', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    for (const path of ['/jobs', job.path, `/companies/${company.slug}`, '/api/v1/jobs']) {
      const response = await client.get(path).header('origin', 'https://bright.example')
      assert.isUndefined(response.header('access-control-allow-origin'), path)
    }
  })

  test('a long list ends with a link to the rest', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const row = await db.from('jobs').where('id', job.id).first()
    const { id, search_vector: vector, ...copy } = row
    await db.table('jobs').multiInsert(Array.from({ length: MAX_LISTED + 1 }, () => copy))

    const html = await textOf(client, frameOf(company))
    assert.lengthOf(html.match(/<li>/g)!, MAX_LISTED)
    assert.include(html, `href="http://localhost:3333/companies/${company.slug}" target="_top"`)
    assert.include(html, `See all ${MAX_LISTED + 2} open jobs`)
    const { jobs, total } = await bodyOf(client, jsonOf(company))
    assert.deepEqual([jobs.length, total], [MAX_LISTED, MAX_LISTED + 2])
  })

  test('nobody is signed in there and nothing is left in the browser', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    for (const path of [frameOf(company), jsonOf(company), '/embed/jobs.js', '/embed/nothing']) {
      const guest = await client.get(path)
      const known = await client.get(path).loginAs(owner)
      assert.equal(known.text(), guest.text(), path)
      for (const response of [guest, known]) {
        assert.isUndefined(response.header('set-cookie'), path)
        assert.notMatch(response.text(), /csrf|<form|data-page/i)
        assert.notInclude(response.text(), owner.email)
      }
    }
    // Reading the advert leaves nothing new either.
    const plain = await client.get(job.path)
    const fromSite = await client.get(`${job.path}?via=site`)
    assert.sameMembers(Object.keys(fromSite.cookies()), Object.keys(plain.cookies()))
    assert.notInclude(JSON.stringify(fromSite.session()), 'from_site')
  })

  test('the framed page may load nothing and run one script', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJob(company)
    const response = await client.get(frameOf(company))
    const policy = response.header('content-security-policy')!
    assert.match(
      policy,
      /^default-src 'none'; style-src 'sha256-[\w+/=]+'; script-src 'sha256-[\w+/=]+'; base-uri 'none'; form-action 'none'; frame-ancestors \*$/
    )
    assert.equal(response.header('x-robots-tag'), 'noindex')
    assert.equal(response.header('x-content-type-options'), 'nosniff')
    assert.equal(response.header('cache-control'), 'public, max-age=60')
    assert.notMatch(response.text(), /<(img|link|iframe)|src=/)

    // What the policy allows is what stands in the page, to the letter.
    const { createHash } = await import('node:crypto')
    for (const tag of ['style', 'script']) {
      const text = response.text().match(new RegExp(`<${tag}>([^]*?)</${tag}>`))![1]
      const hash = createHash('sha256').update(text).digest('base64')
      assert.include(policy, `${tag}-src 'sha256-${hash}'`)
    }
  })

  test('the script is one file for all companies', async ({ client, assert }) => {
    const response = await client.get('/embed/jobs.js')
    response.assertStatus(200)
    assert.include(response.header('content-type'), 'text/javascript')
    assert.equal(response.header('cache-control'), 'public, max-age=3600')
    assert.include(response.text(), 'data-company')
  })
})

test.group('Who may frame what', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  function refuses(response: { header(name: string): string | undefined }) {
    return (
      response.header('x-frame-options') === 'DENY' &&
      /(^|;)\s*frame-ancestors 'none'(;|$)/.test(response.header('content-security-policy') ?? '')
    )
  }

  test('pages with something in them refuse, for everybody', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()
    const admin = await createUser({ role: 'admin' })
    const application = await createApplication(job, candidate)
    const pages: Array<[User | null, string, number]> = [
      [null, '/', 200],
      [null, '/jobs', 200],
      [null, `${job.path}?via=site`, 200],
      [null, `/companies/${company.slug}`, 200],
      [null, '/login', 200],
      [null, '/privacy', 200],
      [null, '/applications', 302],
      [null, '/no/such/page', 404],
      [null, '/jobs/999999999', 404],
      [null, '/embed/999999999', 404],
      [null, '/embed/no/such/page', 404],
      [null, `${jsonOf(company)}`, 200],
      [null, '/embed/jobs.js', 200],
      [candidate, `/applications/${application.id}`, 200],
      [candidate, '/profile', 200],
      [candidate, '/account', 200],
      [candidate, '/employer', 403],
      [candidate, '/no/such/page', 404],
      [owner, '/employer', 200],
      [owner, '/employer/embed', 200],
      [owner, '/employer/company', 200],
      [owner, `/employer/applications/${application.id}`, 200],
      [owner, '/employer/applications/999999999', 404],
      [admin, '/admin/reports', 200],
      [admin, '/admin/companies', 200],
      [admin, '/admin/house', 200],
    ]
    for (const [user, path, status] of pages) {
      const request = client.get(path).redirects(0)
      const response = await (user ? request.loginAs(user) : request)
      assert.equal(response.status(), status, path)
      assert.isTrue(refuses(response), `${path} may be framed`)
    }
  })

  test('of all routes only the list may be framed', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const users = [null, owner, await createUser(), await createUser({ role: 'admin' })]
    const patterns = Object.values(router.toJSON())
      .flat()
      .filter((route) => route.methods.includes('GET'))
      .map((route) => route.pattern)
      // The API answers programs, with JSON and files.
      .filter((pattern) => !pattern.startsWith('/api/'))
    assert.isAbove(patterns.length, 100)

    const framed = new Set<string>()
    for (const pattern of patterns) {
      const path = pattern.replace(/:company\b/, companyRef(company)).replace(/:\w+\??/g, '1')
      for (const user of users) {
        const request = client.get(path).redirects(0)
        const response = await (user ? request.loginAs(user) : request)
        if (!refuses(response)) framed.add(pattern)
      }
    }
    assert.deepEqual([...framed], ['/embed/:company'])
  }).timeout(120_000)

  test('the list may be framed by anybody, and both headers say so', async ({ client, assert }) => {
    const { company } = await createCompany()
    for (const path of [frameOf(company), `${frameOf(company)}?theme=dark`]) {
      const response = await client.get(path)
      assert.isUndefined(response.header('x-frame-options'))
      assert.match(response.header('content-security-policy')!, /; frame-ancestors \*$/)
    }
  })
})

test.group('Who came from the company’s site', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('survives signing in, is on the form, and is stored with the application', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const candidate = await createUser()

    const start = await client.get(`${job.path}/apply/from-site`).redirects(0)
    start.assertStatus(302)
    start.assertHeader('location', `${job.path}/apply`)
    assert.deepEqual(start.session().from_site, [job.id])

    const kept = { from_site: [job.id] }
    const form = await client
      .get(`${job.path}/apply`)
      .loginAs(candidate)
      .withSession(kept)
      .withInertia()
    assert.isTrue(form.inertiaProps.fromSite)

    const sent = await apply(client, job, candidate, { fromSite: '1' }).withSession(kept)
    sent.assertStatus(302)
    assert.deepEqual(sent.session().from_site, [])
    const application = await Application.findByOrFail('job_id', job.id)
    assert.equal(application.source, 'company_site')

    const team = await client
      .get(`/employer/applications/${application.id}`)
      .loginAs(owner)
      .withInertia()
    assert.equal((team.inertiaProps.application as any).source, 'company_site')
    const own = await client.get(`/applications/${application.id}`).loginAs(candidate).withInertia()
    assert.equal(own.inertiaProps.source, 'company_site')
  })

  test('is not stored without a note, without a yes, or for another advert', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const other = await createJob(company)
    const tries: Array<{ fields: Record<string, string>; session: Record<string, number[]> }> = [
      { fields: { fromSite: '1' }, session: {} },
      { fields: { fromSite: '1' }, session: { from_site: [other.id] } },
      { fields: { fromSite: '0' }, session: { from_site: [job.id] } },
      { fields: {}, session: { from_site: [job.id] } },
    ]
    for (const { fields, session } of tries) {
      const candidate = await createUser()
      const sent = await apply(client, job, candidate, fields).withSession(session)
      sent.assertStatus(302)
      const application = await Application.findByOrFail('candidate_id', candidate.id)
      assert.isNull(application.source)
    }
  })

  test('the mark survives the redirect to a new title', async ({ client }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const marked = await client.get(`/jobs/${job.id}-old-title?via=site`).redirects(0)
    marked.assertStatus(301)
    marked.assertHeader('location', `${job.path}?via=site`)
    const plain = await client.get(`/jobs/${job.id}-old-title?q=1`).redirects(0)
    plain.assertHeader('location', job.path)
  })

  test('the page counts them and is open to the whole team only', async ({ client, assert }) => {
    const { company } = await createCompany()
    const member = await addMember(company)
    const { company: other } = await createCompany()
    const job = await createJob(company)
    const marked = await createApplication(job)
    await marked.merge({ source: 'company_site' }).save()
    await createApplication(job)
    const old = await createApplication(job)
    await db
      .from('applications')
      .where('id', old.id)
      .update({ source: 'company_site', created_at: DateTime.now().minus({ years: 1 }).toJSDate() })
    const theirs = await createApplication(await createJob(other))
    await theirs.merge({ source: 'company_site' }).save()

    const page = await client.get('/employer/embed').loginAs(member).withInertia()
    page.assertStatus(200)
    assert.deepEqual(page.inertiaProps.applied, { total: 2, fromSite: 1 })
    assert.equal(page.inertiaProps.company, companyRef(company))
    const refused = await client.get('/employer/embed').loginAs(await createUser())
    refused.assertStatus(403)
  })

  test('goes when the candidate deletes the account', async ({ assert }) => {
    const { company } = await createCompany()
    const candidate = await createUser()
    const application = await createApplication(await createJob(company), candidate)
    await application.merge({ source: 'company_site' }).save()
    await deleteAccount(candidate)
    await application.refresh()
    assert.isNull(application.source)
  })
})
