import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import type Company from '#models/company'
import Job from '#models/job'
import Tag from '#models/tag'
import type User from '#models/user'
import type { Match } from '#domain/matching'
import { makeSnapshot } from '#domain/profile'
import { addExperience, addSkill, loadStructuredProfile } from '#services/profile_service'
import { createApplication, createCompany, createJob, createUser } from '#tests/helpers'

type Asked = { required?: boolean; min_years?: number | null }

async function createJobAsking(
  company: Company,
  skills: Record<string, Asked>,
  overrides: Parameters<typeof createJob>[1] = {}
) {
  const job = await createJob(company, { seniority: 'junior', ...overrides })
  const tags = await Tag.findOrCreateMany(Object.keys(skills))
  await job
    .related('tags')
    .attach(Object.fromEntries(tags.map((tag, i) => [tag.id, Object.values(skills)[i]])))
  return job
}

async function candidateWith(skills: Record<string, number | null>, fullName?: string) {
  const user = await createUser({ fullName })
  for (const [name, years] of Object.entries(skills)) await addSkill(user.id, { name, years })
  return user
}

/** An application with the copy that applying makes. */
async function apply(job: Job, user: User, status?: Parameters<typeof createApplication>[2]) {
  const application = await createApplication(job, user, status)
  application.profileSnapshot = makeSnapshot(await loadStructuredProfile(user.id))
  return application.save()
}

async function propsOf<T>(client: ApiClient, user: User | null, url: string) {
  const request = client.get(url).withInertia()
  if (user) request.loginAs(user)
  const response = await request
  response.assertStatus(200)
  return response.inertiaProps as T
}

type ListProps = {
  sort: string
  meta: { currentPage: number; lastPage: number }
  ranking: { known: number; unknown: number; unknownPage: number; advertHasSkills: boolean } | null
  applications: Array<{ name: string; match: Match | null }>
}
type JobProps = { job: { match: Match | null; skills: unknown[] } }
type ForYouProps = { hasSkills: boolean; jobs: Array<{ id: number; title: string; match: Match }> }

const scoreOf = (match: Match | null) => (match?.known ? match.score : null)

test.group('Match: sorting applicants', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function advertWithApplicants() {
    const { company, owner } = await createCompany()
    const job = await createJobAsking(company, {
      Go: { required: true },
      Kafka: { required: true },
    })
    await apply(job, await candidateWith({ Go: 3 }, 'Half Fit'))
    await apply(job, await candidateWith({ Go: 3, Kafka: 1 }, 'Full Fit'), 'interview')
    await createApplication(job, await createUser({ fullName: 'Old Application' }))
    await apply(job, await candidateWith({ Cooking: 9 }, 'No Fit'))
    await apply(job, await createUser({ fullName: 'Empty Profile' }))
    return { job, owner, url: `/employer/jobs/${job.id}/applicants` }
  }

  test('nothing is ranked until the employer asks for it', async ({ client, assert }) => {
    const { owner, url } = await advertWithApplicants()
    const props = await propsOf<ListProps>(client, owner, url)
    assert.equal(props.sort, 'newest')
    assert.isNull(props.ranking)
    assert.deepEqual(
      props.applications.map((a) => a.name),
      ['Empty Profile', 'No Fit', 'Old Application', 'Full Fit', 'Half Fit']
    )
    assert.isTrue(props.applications.every((a) => a.match === null))
  })

  test('best first, and unknown ones after them without a score', async ({ client, assert }) => {
    const { owner, url } = await advertWithApplicants()
    const props = await propsOf<ListProps>(client, owner, `${url}?sort=match`)
    assert.deepEqual(
      props.applications.map((a) => [a.name, scoreOf(a.match)]),
      [
        ['Full Fit', 100],
        ['Half Fit', 50],
        ['No Fit', 0],
        ['Empty Profile', null],
        ['Old Application', null],
      ]
    )
    assert.deepEqual(props.ranking, {
      known: 3,
      unknown: 2,
      unknownPage: 1,
      advertHasSkills: true,
    })
    assert.deepEqual(props.applications[1].match, {
      known: true,
      score: 50,
      coverage: 'full',
      reasons: [{ type: 'skills', group: 'required', matched: 1, total: 2, missing: ['Kafka'] }],
    })
  })

  test('works together with the stage and the search by name', async ({ client, assert }) => {
    const { owner, url } = await advertWithApplicants()
    const stage = await propsOf<ListProps>(client, owner, `${url}?sort=match&stage=new`)
    assert.deepEqual(
      stage.applications.map((a) => a.name),
      ['Half Fit', 'No Fit', 'Empty Profile', 'Old Application']
    )
    const named = await propsOf<ListProps>(client, owner, `${url}?sort=match&q=fit&stage=new`)
    assert.deepEqual(
      named.applications.map((a) => a.name),
      ['Half Fit', 'No Fit']
    )
  })

  test('goes over pages without losing anybody', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJobAsking(company, { Go: { required: true, min_years: 20 } })
    const user = await candidateWith({ Go: 1 })
    const copy = makeSnapshot(await loadStructuredProfile(user.id))
    for (let i = 0; i < 53; i++) {
      const application = await createApplication(job, await createUser({ fullName: `A${i}` }))
      if (i >= 52) continue
      const skills = [{ ...copy.skills[0], years: i % 20 }]
      await application.merge({ profileSnapshot: { ...copy, skills } }).save()
    }
    const url = `/employer/jobs/${job.id}/applicants?sort=match`
    const first = await propsOf<ListProps>(client, owner, url)
    const second = await propsOf<ListProps>(client, owner, `${url}&page=2`)
    assert.deepEqual(first.meta, { currentPage: 1, lastPage: 2 })
    assert.lengthOf(first.applications, 50)
    assert.lengthOf(second.applications, 3)
    assert.equal(first.ranking!.unknownPage, 2)
    const all = [...first.applications, ...second.applications]
    assert.lengthOf(new Set(all.map((a) => a.name)), 53)
    const scores = all.map((a) => scoreOf(a.match))
    assert.isNull(scores.pop()!)
    assert.deepEqual(
      scores,
      [...scores].sort((a, b) => b! - a!)
    )
  })

  test('uses the copy on the application, not the profile of today', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJobAsking(company, { Go: { required: true } })
    const user = await candidateWith({ Python: 2 })
    const application = await apply(job, user)
    await addSkill(user.id, { name: 'Go', years: 5 })

    const list = await propsOf<ListProps>(
      client,
      owner,
      `/employer/jobs/${job.id}/applicants?sort=match`
    )
    assert.equal(scoreOf(list.applications[0].match), 0)
    const detail = await propsOf<{ application: { match: Match } }>(
      client,
      owner,
      `/employer/applications/${application.id}`
    )
    assert.equal(scoreOf(detail.application.match), 0)
    const own = await propsOf<JobProps>(client, user, job.path)
    assert.equal(scoreOf(own.job.match), 100)
  })

  test('a change of the advert shows at once', async ({ client, assert }) => {
    const { owner, job, url } = await advertWithApplicants()
    await db.from('job_tags').where('job_id', job.id).update({ required: false })
    const kafka = await Tag.findByOrFail('slug', 'kafka')
    await db
      .from('job_tags')
      .where({ job_id: job.id, tag_id: kafka.id })
      .update({ required: true, min_years: 2 })
    const props = await propsOf<ListProps>(client, owner, `${url}?sort=match`)
    // Kafka for one of two years is 0.75 of four fifths.
    assert.deepEqual(
      props.applications.slice(0, 3).map((a) => scoreOf(a.match)),
      [80, 20, 0]
    )
  })

  test('an advert without tags compares nobody', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await apply(job, await candidateWith({ Go: 3 }))
    const props = await propsOf<ListProps>(
      client,
      owner,
      `/employer/jobs/${job.id}/applicants?sort=match`
    )
    assert.isFalse(props.ranking!.advertHasSkills)
    assert.deepEqual(props.applications[0].match, { known: false, why: 'advert_without_skills' })
  })

  test('the download has no scores', async ({ client, assert }) => {
    const { owner, job } = await advertWithApplicants()
    const response = await client
      .get(`/employer/jobs/${job.id}/applicants.csv?sort=match`)
      .loginAs(owner)
    assert.notInclude(response.text().toLowerCase(), 'match')
  })
})

test.group('Match: who sees it', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('another company and candidates get no scores of applicants', async ({ client }) => {
    const { company } = await createCompany()
    const other = await createCompany()
    const job = await createJobAsking(company, { Go: { required: true } })
    const candidate = await candidateWith({ Go: 1 })
    const application = await apply(job, candidate)

    for (const url of [
      `/employer/jobs/${job.id}/applicants?sort=match`,
      `/employer/applications/${application.id}`,
    ]) {
      const stranger = await client.get(url).loginAs(other.owner)
      stranger.assertStatus(404)
      const applicant = await client.get(url).loginAs(candidate)
      applicant.assertStatus(403)
    }
  })

  test('on an advert, candidates see their own fit and nobody else sees any', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJobAsking(company, { Go: { required: true }, SQL: { required: true } })
    const strong = await candidateWith({ Go: 1, SQL: 1 })
    const weak = await candidateWith({ Go: 1 })
    await apply(job, strong)

    const scoreFor = async (user: User | null) => {
      const props = await propsOf<JobProps>(client, user, job.path)
      return props.job.match
    }
    assert.equal(scoreOf(await scoreFor(strong)), 100)
    assert.equal(scoreOf(await scoreFor(weak)), 50)
    assert.deepEqual(await scoreFor(await createUser()), { known: false, why: 'no_skills' })
    for (const user of [null, owner, await createUser({ role: 'admin' })]) {
      assert.isNull(await scoreFor(user))
    }
  })

  test('candidates do not get the score the company sees', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJobAsking(company, { Go: { required: true } })
    const user = await candidateWith({ Go: 1 })
    const application = await apply(job, user)
    const page = await propsOf<object>(client, user, `/applications/${application.id}`)
    assert.notInclude(JSON.stringify(page), '"score"')
  })
})

test.group('Match: jobs for you', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('lists open adverts that share a skill, the best first', async ({ client, assert }) => {
    const { company } = await createCompany()
    const { company: suspended } = await createCompany()
    await suspended.merge({ suspendedAt: DateTime.now() }).save()
    const go = { Go: { required: true } }

    await createJobAsking(company, { ...go, Kafka: { required: true } }, { title: 'Half' })
    await createJobAsking(company, go, { title: 'Full' })
    await createJobAsking(company, { Cooking: { required: true } }, { title: 'Other trade' })
    await createJob(company, { title: 'No tags' })
    await createJobAsking(company, go, { title: 'Draft', status: 'draft' })
    await createJobAsking(company, go, { title: 'Closed', status: 'closed' })
    await createJobAsking(company, go, {
      title: 'Run out',
      expiresAt: DateTime.now().minus({ hours: 1 }),
    })
    const hidden = await createJobAsking(company, go, { title: 'Hidden' })
    await hidden.merge({ hiddenAt: DateTime.now() }).save()
    await createJobAsking(suspended, go, { title: 'Suspended company' })
    const user = await candidateWith({ Go: 2 })
    await apply(await createJobAsking(company, go, { title: 'Applied' }), user)
    await apply(await createJobAsking(company, go, { title: 'Withdrawn' }), user, 'withdrawn')

    const props = await propsOf<ForYouProps>(client, user, '/for-you')
    assert.isTrue(props.hasSkills)
    assert.deepEqual(
      props.jobs.map((job) => [job.title, scoreOf(job.match)]),
      [
        ['Full', 100],
        ['Half', 50],
      ]
    )
  })

  test('without skills it says what is missing', async ({ client, assert }) => {
    const { company } = await createCompany()
    await createJobAsking(company, { Go: {} })
    const user = await createUser()
    await addExperience(user.id, { title: 'Cook', company: 'Inn', startMonth: '2020-01' })
    assert.deepInclude(await propsOf<ForYouProps>(client, user, '/for-you'), {
      hasSkills: false,
      jobs: [],
    })
  })

  test('is for candidates only', async ({ client }) => {
    const { owner } = await createCompany()
    const employer = await client.get('/for-you').loginAs(owner)
    employer.assertStatus(403)
    const guest = await client.get('/for-you').redirects(0)
    guest.assertStatus(302)
  })
})

test.group('Match: what an advert asks for', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const advert = {
    title: 'Platform Engineer',
    description: 'Run the platform that everything else here stands on.',
    remotePolicy: 'remote',
    employmentType: 'full_time',
    seniority: 'mid',
    tags: ['Go', 'Kafka', 'C++'],
  }
  const requirements = [
    { tag: 'go', required: true, minYears: 3 },
    { tag: 'C++', required: true },
    { tag: 'Rust', required: true },
  ]
  /** The newest advert of a company. */
  const latest = (company: Company) =>
    Job.query().where('company_id', company.id).orderBy('id', 'desc').preload('tags').firstOrFail()
  const asked = (job: Job) => job.skills.map((s) => [s.name, s.required, s.minYears])

  test('is saved, kept, changed, copied and shown', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const send = (method: 'post' | 'put', url: string, body: object) =>
      client[method](url).json(body).withCsrfToken().loginAs(owner).redirects(0)

    await send('post', '/employer/jobs', { ...advert, requirements })
    const saved = [
      ['C++', true, null],
      ['Go', true, 3],
      ['Kafka', false, null],
    ]
    const job = await latest(company)
    assert.deepEqual(asked(job), saved)

    // A caller that only knows about tags does not wipe the rest.
    await send('put', `/employer/jobs/${job.id}`, { ...advert, tags: [...advert.tags, 'SQL'] })
    assert.deepEqual(asked(await latest(company)), [...saved, ['SQL', false, null]])

    await send('post', `/employer/jobs/${job.id}/duplicate`, {})
    const copy = await latest(company)
    assert.notEqual(copy.id, job.id)
    assert.deepEqual(asked(copy), [...saved, ['SQL', false, null]])

    await send('put', `/employer/jobs/${copy.id}`, {
      ...advert,
      requirements: [{ tag: 'Kafka', required: true, minYears: 1 }],
    })
    assert.deepEqual(asked(await latest(company)), [
      ['Kafka', true, 1],
      ['C++', false, null],
      ['Go', false, null],
    ])

    const form = await propsOf<{ job: { requirements: object[] } }>(
      client,
      owner,
      `/employer/jobs/${job.id}/edit`
    )
    assert.deepInclude(form.job.requirements, {
      slug: 'go',
      name: 'Go',
      required: true,
      minYears: 3,
    })
    const page = await propsOf<JobProps>(client, owner, job.path)
    assert.deepEqual(page.job.skills, form.job.requirements)

    const untagged = { ...advert, tags: [], requirements: [] }
    await send('put', `/employer/jobs/${copy.id}`, untagged)
    assert.deepEqual(asked(await latest(company)), [])
  })

  test('years outside of 1 to 20 are refused', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    for (const minYears of [0, 21, 1.5, 'many']) {
      const response = await client
        .post('/employer/jobs')
        .json({ ...advert, requirements: [{ tag: 'Go', required: true, minYears }] })
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)
      const errors = response.flashMessage('inputErrorsBag') as Record<string, string[]>
      assert.include(Object.keys(errors), 'requirements.0.minYears')
    }
    assert.isNull(await Job.findBy('company_id', company.id))
  })
})
