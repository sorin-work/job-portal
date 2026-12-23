import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Job from '#models/job'
import CompanyMember from '#models/company_member'
import { addMember, createCompany, createJob, createUser } from '#tests/helpers'

const advert = {
  title: 'Senior TypeScript Developer',
  description: '## About the role\n\nYou will build our **booking** platform with a small team.',
  location: 'Lisbon',
  remotePolicy: 'hybrid',
  employmentType: 'full_time',
  seniority: 'senior',
  salaryMin: 50000,
  salaryMax: 65000,
  salaryCurrency: 'EUR',
  salaryPeriod: 'year',
  advertDays: 21,
  tags: ['TypeScript', 'PostgreSQL', 'typescript'],
}

test.group('Employer adverts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a member creates a draft with rendered markdown and tags', async ({ client, assert }) => {
    const { company } = await createCompany()
    const member = await addMember(company)

    const response = await client
      .post('/employer/jobs')
      .json(advert)
      .withCsrfToken()
      .loginAs(member)
      .redirects(0)

    response.assertStatus(302)
    const job = await Job.query().where('company_id', company.id).preload('tags').firstOrFail()
    assert.equal(job.status, 'draft')
    assert.equal(job.slug, 'senior-typescript-developer')
    assert.include(job.descriptionHtml, '<h2>About the role</h2>')
    assert.sameMembers(
      job.tags.map((tag) => tag.name),
      ['TypeScript', 'PostgreSQL']
    )
  })

  test('refuses a salary range upside down and a salary without currency', async ({
    client,
    assert,
  }) => {
    const { owner } = await createCompany()
    await client
      .post('/employer/jobs')
      .json({ ...advert, salaryMin: 70000, salaryMax: 60000 })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    await client
      .post('/employer/jobs')
      .json({ ...advert, salaryCurrency: undefined })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)

    assert.equal(
      await Job.query()
        .count('* as total')
        .first()
        .then((r) => Number(r!.$extras.total)),
      0
    )
  })

  test('publishing sets the run and closing ends it', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company, { status: 'draft' })
    job.advertDays = 14
    await job.save()

    await client.post(`/employer/jobs/${job.id}/publish`).withCsrfToken().loginAs(owner)
    await job.refresh()
    assert.equal(job.status, 'published')
    assert.equal(Math.round(job.expiresAt!.diff(job.publishedAt!, 'days').days), 14)

    await client.post(`/employer/jobs/${job.id}/close`).withCsrfToken().loginAs(owner)
    await job.refresh()
    assert.equal(job.status, 'closed')
    assert.isNotNull(job.closedAt)
  })

  test('an unverified employer cannot publish', async ({ client, assert }) => {
    const { company } = await createCompany()
    const member = await createUser({ role: 'employer', verified: false })
    await CompanyMember.create({
      companyId: company.id,
      userId: member.id,
      role: 'recruiter',
    })
    const job = await createJob(company, { status: 'draft' })

    await client.post(`/employer/jobs/${job.id}/publish`).withCsrfToken().loginAs(member)
    await job.refresh()
    assert.equal(job.status, 'draft')
  })

  test('only drafts can be deleted', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const draft = await createJob(company, { status: 'draft' })
    const live = await createJob(company, { status: 'published' })

    await client.delete(`/employer/jobs/${draft.id}`).withCsrfToken().loginAs(owner)
    await client.delete(`/employer/jobs/${live.id}`).withCsrfToken().loginAs(owner)

    assert.isNull(await Job.find(draft.id))
    assert.isNotNull(await Job.find(live.id))
  })

  test('another company gets a 404 for every advert route', async ({ client, assert }) => {
    const mine = await createCompany()
    const theirs = await createCompany()
    const job = await createJob(theirs.company, { status: 'draft', title: 'Their Job' })

    const edit = await client.get(`/employer/jobs/${job.id}/edit`).loginAs(mine.owner)
    edit.assertStatus(404)
    const update = await client
      .put(`/employer/jobs/${job.id}`)
      .json(advert)
      .withCsrfToken()
      .loginAs(mine.owner)
    update.assertStatus(404)
    const publish = await client
      .post(`/employer/jobs/${job.id}/publish`)
      .withCsrfToken()
      .loginAs(mine.owner)
    publish.assertStatus(404)

    await job.refresh()
    assert.equal(job.title, 'Their Job')
    assert.equal(job.status, 'draft')
  })

  test('the list only shows the own company', async ({ client }) => {
    const mine = await createCompany()
    const theirs = await createCompany()
    await createJob(mine.company, { title: 'Mine' })
    await createJob(theirs.company, { title: 'Theirs' })

    const response = await client.get('/employer/jobs').withInertia().loginAs(mine.owner)
    const props = response.inertiaProps as { jobs: Array<{ title: string }> }
    response.assert!.deepEqual(
      props.jobs.map((job) => job.title),
      ['Mine']
    )
  })
})

test.group('Screening questions', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('are saved in order, edited in place and removed', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await client
      .post('/employer/jobs')
      .json({
        ...advert,
        questions: [
          { prompt: 'Do you have the right to work in Portugal?', kind: 'yes_no', required: true },
          { prompt: 'Which project are you proudest of?', kind: 'text', required: false },
        ],
      })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)

    const job = await Job.query().where('company_id', company.id).preload('questions').firstOrFail()
    assert.deepEqual(
      job.questions.map((q) => [q.position, q.kind]),
      [
        [0, 'yes_no'],
        [1, 'text'],
      ]
    )
    const [first] = job.questions

    await client
      .put(`/employer/jobs/${job.id}`)
      .json({
        ...advert,
        questions: [
          { id: first.id, prompt: 'Can you work in Portugal?', kind: 'yes_no', required: true },
        ],
      })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)

    await job.load('questions')
    assert.lengthOf(job.questions, 1)
    assert.equal(job.questions[0].id, first.id)
    assert.equal(job.questions[0].prompt, 'Can you work in Portugal?')
  })

  test('at most ten', async ({ client, assert }) => {
    const { owner } = await createCompany()
    const questions = Array.from({ length: 11 }, (_, i) => ({
      prompt: `Question number ${i}`,
      kind: 'text',
      required: false,
    }))
    await client
      .post('/employer/jobs')
      .json({ ...advert, questions })
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    assert.lengthOf(await Job.all(), 0)
  })
})

test.group('Advert helpers', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('the preview renders and sanitises without saving', async ({ client, assert }) => {
    const { owner } = await createCompany()
    const response = await client
      .post('/employer/jobs/preview')
      .json({ description: '**Hi** <script>x</script>' })
      .withCsrfToken()
      .loginAs(owner)
    response.assertStatus(200)
    assert.include(response.body().html, '<strong>Hi</strong>')
    assert.notInclude(response.body().html, 'script')
    assert.lengthOf(await Job.all(), 0)
  })

  test('duplicating makes a draft with the same tags and questions', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await client.post('/employer/jobs').json(advert).withCsrfToken().loginAs(owner).redirects(0)
    const original = await Job.findByOrFail('company_id', company.id)
    original.status = 'published'
    await original.save()

    await client
      .post(`/employer/jobs/${original.id}/duplicate`)
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)

    const copy = await Job.query()
      .where('company_id', company.id)
      .whereNot('id', original.id)
      .preload('tags')
      .firstOrFail()
    assert.equal(copy.status, 'draft')
    assert.equal(copy.title, original.title)
    assert.lengthOf(copy.tags, 2)
  })
})
