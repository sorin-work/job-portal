import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import Application from '#models/application'
import CandidateEducation from '#models/candidate_education'
import CandidateExperience from '#models/candidate_experience'
import CandidateSkill from '#models/candidate_skill'
import Job from '#models/job'
import Tag from '#models/tag'
import type User from '#models/user'
import { PROFILE_LIMITS } from '#domain/profile'
import {
  ProfileRefused,
  addEducation,
  addExperience,
  addSkill,
  loadStructuredProfile,
  removeSkill,
  updateSkill,
} from '#services/profile_service'
import { createApplication, createCompany, createJob, createUser } from '#tests/helpers'

const cvFile = app.makePath('tests/fixtures', 'cv.pdf')

/** Sends a form like the profile page does; answers the errors it shows. */
async function send(
  client: ApiClient,
  user: User,
  method: 'post' | 'put' | 'delete',
  url: string,
  body: object = {}
) {
  const response = await client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)
  const bag = response.flashMessage('errorsBag') ?? {}
  const errors = { ...response.flashMessage('inputErrorsBag'), ...bag } as Record<string, unknown>
  return { response, fields: Object.keys(errors).filter((key) => !key.startsWith('E_')) }
}

const experience = { title: 'Developer', company: 'Acme', startMonth: '2020-01' }

test.group('Structured profile', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a candidate adds, changes and removes entries', async ({ client, assert }) => {
    const user = await createUser()
    await send(client, user, 'post', '/profile/skills', { name: 'PostgreSQL', level: 3, years: 5 })
    await send(client, user, 'post', '/profile/experience', experience)
    await send(client, user, 'post', '/profile/education', { school: 'TU Delft', endYear: 2018 })

    const page = await client.get('/profile').withInertia().loginAs(user)
    const { structured } = page.inertiaProps as {
      structured: Awaited<ReturnType<typeof loadStructuredProfile>>
    }
    const [skill] = structured.skills
    const [job] = structured.experiences
    const [study] = structured.educations
    assert.include(skill, {
      name: 'PostgreSQL',
      slug: 'postgresql',
      level: 3,
      years: 5,
      source: 'manual',
    })
    assert.include(job, { startMonth: '2020-01', endMonth: null, location: null })
    assert.include(study, { school: 'TU Delft', startYear: null, endYear: 2018 })
    const stored = await db
      .from('candidate_experiences')
      .select(db.raw('start_month::text'))
      .first()
    assert.equal(stored.start_month, '2020-01-01')

    await send(client, user, 'put', `/profile/skills/${skill.id}`, { name: 'PostgreSQL', level: 4 })
    await send(client, user, 'put', `/profile/experience/${job.id}`, {
      ...experience,
      endMonth: '2021-06',
    })
    await send(client, user, 'put', `/profile/education/${study.id}`, {
      school: 'TU Delft',
      degree: 'MSc',
    })
    const changed = await loadStructuredProfile(user.id)
    assert.include(changed.skills[0], { level: 4, years: null })
    assert.include(changed.experiences[0], { startMonth: '2020-01', endMonth: '2021-06' })
    assert.include(changed.educations[0], { degree: 'MSc', endYear: null })

    await send(client, user, 'delete', `/profile/skills/${skill.id}`)
    await send(client, user, 'delete', `/profile/experience/${job.id}`)
    await send(client, user, 'delete', `/profile/education/${study.id}`)
    assert.deepEqual(await loadStructuredProfile(user.id), {
      skills: [],
      experiences: [],
      educations: [],
    })
  })

  test('mistakes come back at their field and store nothing', async ({ client, assert }) => {
    const user = await createUser()
    const skills = '/profile/skills'
    const jobs = '/profile/experience'
    const cases: Array<[string, object, string]> = [
      [skills, {}, 'name'],
      [skills, { name: 'x'.repeat(41) }, 'name'],
      [skills, { name: '日本語' }, 'name'],
      [skills, { name: 'Go', level: 5 }, 'level'],
      [skills, { name: 'Go', years: 'many' }, 'years'],
      [skills, { name: 'Go', years: 61 }, 'years'],
      [jobs, { ...experience, title: '' }, 'title'],
      [jobs, { ...experience, startMonth: undefined }, 'startMonth'],
      [jobs, { ...experience, startMonth: '2999-01' }, 'startMonth'],
      [jobs, { ...experience, endMonth: '2019-12' }, 'endMonth'],
      ['/profile/education', { school: 'X', startYear: 2020, endYear: 2019 }, 'endYear'],
      ['/profile/education', { school: 'X', startYear: 99999999999 }, 'startYear'],
    ]
    for (const [url, body, field] of cases) {
      const { fields } = await send(client, user, 'post', url, body)
      assert.deepEqual(fields, [field], JSON.stringify(body))
    }
    assert.deepEqual(await loadStructuredProfile(user.id), {
      skills: [],
      experiences: [],
      educations: [],
    })
  })

  test('the same skill is refused in any spelling', async ({ client, assert }) => {
    const user = await createUser()
    await addSkill(user.id, { name: 'PostgreSQL' })
    const second = await addSkill(user.id, { name: 'C' })
    const { fields } = await send(client, user, 'post', '/profile/skills', { name: 'postgresql' })
    assert.deepEqual(fields, ['name'])
    const { fields: renamed } = await send(client, user, 'put', `/profile/skills/${second.id}`, {
      name: 'Postgresql',
    })
    assert.deepEqual(renamed, ['name'])

    await addSkill(user.id, { name: 'C++' })
    await addSkill(user.id, { name: 'C#' })
    const { skills } = await loadStructuredProfile(user.id)
    assert.sameMembers(
      skills.map((skill) => skill.name),
      ['PostgreSQL', 'C', 'C++', 'C#']
    )
  })

  test('a profile holds 50 skills, 30 jobs and 20 schools', async ({ client, assert }) => {
    const user = await createUser()
    for (let i = 0; i < PROFILE_LIMITS.skills; i++) await addSkill(user.id, { name: `Skill ${i}` })
    for (let i = 0; i < PROFILE_LIMITS.experiences; i++) await addExperience(user.id, experience)
    for (let i = 0; i < PROFILE_LIMITS.educations; i++) await addEducation(user.id, { school: 'X' })

    const skill = await send(client, user, 'post', '/profile/skills', { name: 'One more' })
    const job = await send(client, user, 'post', '/profile/experience', experience)
    const study = await send(client, user, 'post', '/profile/education', { school: 'X' })
    assert.deepEqual([skill.fields, job.fields, study.fields], [['name'], ['title'], ['school']])
    assert.lengthOf(await CandidateSkill.query().where('user_id', user.id), 50)
    assert.lengthOf(await CandidateExperience.query().where('user_id', user.id), 30)
    assert.lengthOf(await CandidateEducation.query().where('user_id', user.id), 20)
    assert.isNull(await Tag.findBy('slug', 'one-more'))
  })

  test('only your own entries, and only as a candidate', async ({ client, assert }) => {
    const user = await createUser()
    const stranger = await createUser()
    const { owner } = await createCompany()
    const skill = await addSkill(user.id, { name: 'Rust', level: 2 })
    const job = await addExperience(user.id, experience)
    const study = await addEducation(user.id, { school: 'X' })

    const targets: Array<[string, object]> = [
      [`/profile/skills/${skill.id}`, { name: 'Changed' }],
      [`/profile/experience/${job.id}`, { ...experience, title: 'Changed' }],
      [`/profile/education/${study.id}`, { school: 'Changed' }],
    ]
    for (const [url, body] of targets) {
      const put = await send(client, stranger, 'put', url, body)
      put.response.assertStatus(404)
      const remove = await send(client, stranger, 'delete', url)
      remove.response.assertStatus(404)
      const employer = await send(client, owner, 'delete', url)
      employer.response.assertStatus(403)
    }
    const signedOut = await client.post('/profile/skills').withCsrfToken().redirects(0)
    assert.match(signedOut.header('location')!, /^\/login/)
    const profile = await loadStructuredProfile(user.id)
    assert.equal(profile.skills[0].name, 'Rust')
    assert.equal(profile.experiences[0].title, 'Developer')
    assert.equal(profile.educations[0].school, 'X')
  })

  test('changes can join a transaction, and a refusal does not break it', async ({ assert }) => {
    const user = await createUser()
    await db.transaction(async (trx) => {
      await addSkill(user.id, { name: 'Go', source: 'cv' }, trx)
      await assert.rejects(() => addSkill(user.id, { name: 'GO' }, trx), ProfileRefused)
      await addExperience(user.id, { ...experience, source: 'cv' }, trx)
    })
    const profile = await loadStructuredProfile(user.id)
    assert.equal(profile.skills[0].source, 'cv')
    assert.equal(profile.experiences[0].source, 'cv')

    // What the candidate edits by hand is theirs from then on.
    await updateSkill(user.id, profile.skills[0].id, { name: 'Go', years: 2 })
    const edited = await loadStructuredProfile(user.id)
    assert.equal(edited.skills[0].source, 'manual')

    const trx = await db.transaction()
    await addSkill(user.id, { name: 'Elixir' }, trx)
    await trx.rollback()
    const kept = await loadStructuredProfile(user.id)
    assert.lengthOf(kept.skills, 1)
  })
})

test.group('Structured profile: tags stay private', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const suggestions = async (client: ApiClient, user: User) => {
    const response = await client.get('/profile').withInertia().loginAs(user)
    return (response.inertiaProps as { skillSuggestions: string[] }).skillSuggestions
  }
  const tagName = async (client: ApiClient, slug: string) => {
    const response = await client.get(`/jobs?tag=${slug}`).withInertia()
    return (response.inertiaProps as { tagName: string | null }).tagName
  }
  const homeTags = async (client: ApiClient) => {
    const response = await client.get('/').withInertia()
    return (response.inertiaProps as { tags: Array<{ name: string }> }).tags.map((tag) => tag.name)
  }

  test('a made-up skill has no page, no title and is suggested to nobody', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const other = await createUser()
    await addSkill(user.id, { name: 'Zorblax Taming' })

    assert.isNull(await tagName(client, 'zorblax-taming'))
    const html = await client.get('/jobs?tag=zorblax-taming')
    assert.notInclude(html.text(), 'Zorblax')
    assert.notInclude(await homeTags(client), 'Zorblax Taming')
    assert.notInclude(await suggestions(client, other), 'Zorblax Taming')
    const sitemap = await client.get('/sitemap.xml')
    assert.notInclude(sitemap.text(), 'zorblax')
  })

  test('only tags of adverts that anyone can find are listed', async ({ client, assert }) => {
    const user = await createUser()
    const { company } = await createCompany()
    const names = { published: 'Openlang', draft: 'Draftlang', closed: 'Closedlang' } as const
    for (const status of ['published', 'draft', 'closed'] as const) {
      const job = await createJob(company, { status })
      const [tag] = await Tag.findOrCreateMany([names[status]])
      await job.related('tags').attach([tag.id])
    }
    const hidden = await createJob(company)
    const [hiddenTag] = await Tag.findOrCreateMany(['Hiddenlang'])
    await hidden.related('tags').attach([hiddenTag.id])
    await db.from('jobs').where('id', hidden.id).update({ hidden_at: new Date() })

    assert.deepEqual(await homeTags(client), ['Openlang'])
    assert.deepEqual(await suggestions(client, user), ['Openlang'])
    assert.equal(await tagName(client, 'openlang'), 'Openlang')
    for (const slug of ['draftlang', 'closedlang', 'hiddenlang']) {
      assert.isNull(await tagName(client, slug))
    }
  })

  test("nobody reads a candidate's spelling, not even once an advert has the tag", async ({
    client,
    assert,
  }) => {
    const first = await createUser()
    const second = await createUser()
    await addSkill(first.id, { name: '((( pYtHoN )))' })
    await addSkill(second.id, { name: 'python' })
    const theirs = await loadStructuredProfile(second.id)
    assert.equal(theirs.skills[0].name, 'python')

    const { company, owner } = await createCompany()
    const advert = (tag: string) => ({
      title: 'Data person',
      description: 'A description long enough for the validator to accept it.',
      remotePolicy: 'remote',
      employmentType: 'full_time',
      seniority: 'mid',
      tags: [tag],
    })
    await send(client, owner, 'post', '/employer/jobs', advert('Python'))
    await send(client, owner, 'post', '/employer/jobs', advert('PYTHON'))
    const jobs = await Job.query().where('company_id', company.id).preload('tags')
    assert.deepEqual(
      jobs.map((job) => [job.tags[0].name, job.tagsText]),
      [
        ['Python', 'Python'],
        ['Python', 'Python'],
      ]
    )
    const mine = await loadStructuredProfile(first.id)
    assert.equal(mine.skills[0].name, '((( pYtHoN )))')
    assert.equal(mine.skills[0].tagId, jobs[0].tags[0].id)
  })

  test('a tag goes when the last profile or advert stops using it', async ({ assert }) => {
    const user = await createUser()
    const other = await createUser()
    const { company } = await createCompany()
    const job = await createJob(company)
    const [advertTag] = await Tag.findOrCreateMany(['Kotlin'])
    await job.related('tags').attach([advertTag.id])

    const kotlin = await addSkill(user.id, { name: 'Kotlin' })
    const shared = await addSkill(user.id, { name: 'Shared secret' })
    await addSkill(other.id, { name: 'Shared secret' })
    const typo = await addSkill(user.id, { name: 'Own secert' })
    await updateSkill(user.id, typo.id, { name: 'Own secret' })
    assert.isNull(await Tag.findBy('slug', 'own-secert'))

    for (const id of [kotlin.id, shared.id, typo.id]) await removeSkill(user.id, id)
    assert.isNotNull(await Tag.findBy('slug', 'kotlin'))
    assert.isNotNull(await Tag.findBy('slug', 'shared-secret'))
    assert.isNull(await Tag.findBy('slug', 'own-secret'))
  })
})

test.group('Structured profile: the copy on an application', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mail.fake()
    return () => mail.restore()
  })

  test('is made when applying and stays as it was', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const user = await createUser()
    const skill = await addSkill(user.id, { name: 'Rust', level: 4, years: 3, source: 'cv' })
    await addExperience(user.id, { ...experience, endMonth: '2020-12' })
    await addExperience(user.id, { ...experience, startMonth: '2020-07', endMonth: '2021-06' })
    await addEducation(user.id, { school: 'TU Delft', endYear: 2018 })
    await client
      .post(`${job.path}/apply`)
      .file('cv', cvFile)
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)

    const application = await Application.findByOrFail('job_id', job.id)
    assert.equal(application.profileSnapshot?.version, 1)
    assert.deepEqual(
      { ...application.profileSnapshot, version: undefined },
      { ...(await loadStructuredProfile(user.id)), version: undefined }
    )

    await updateSkill(user.id, skill.id, { name: 'Go' })
    type Props = { application: { profile: Record<string, unknown> & { skills: unknown[] } } }
    const employer = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    const { profile } = (employer.inertiaProps as Props).application
    // Neither ids nor where an entry came from.
    assert.deepEqual(profile.skills, [{ name: 'Rust', level: 4, years: 3 }])
    assert.equal(profile.experienceMonths, 18)
    assert.notInclude(JSON.stringify(profile), 'source')

    const candidate = await client
      .get(`/applications/${application.id}`)
      .withInertia()
      .loginAs(user)
    assert.deepEqual((candidate.inertiaProps as Props).application.profile, profile)
  })

  test('applications without a copy still open', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const user = await createUser()
    const application = await createApplication(await createJob(company), user)
    for (const [url, viewer] of [
      [`/employer/applications/${application.id}`, owner],
      [`/applications/${application.id}`, user],
    ] as const) {
      const response = await client.get(url).withInertia().loginAs(viewer)
      response.assertStatus(200)
      const props = response.inertiaProps as { application: { profile: unknown } }
      assert.isNull(props.application.profile)
    }
  })

  test('everything goes with the account, tags included', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const user = await createUser({ password: 'candidate-password' })
    await addSkill(user.id, { name: 'My very own thing' })
    await addExperience(user.id, experience)
    await addEducation(user.id, { school: 'TU Delft' })
    await client
      .post(`${job.path}/apply`)
      .file('cv', cvFile)
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    const application = await Application.findByOrFail('job_id', job.id)
    assert.isNotNull(application.profileSnapshot)

    await send(client, user, 'post', '/account/delete', { password: 'candidate-password' })

    await application.refresh()
    assert.isNotNull(application.anonymisedAt)
    assert.isNull(application.profileSnapshot)
    assert.lengthOf(await CandidateSkill.query().where('user_id', user.id), 0)
    assert.lengthOf(await CandidateExperience.query().where('user_id', user.id), 0)
    assert.lengthOf(await CandidateEducation.query().where('user_id', user.id), 0)
    assert.isNull(await Tag.findBy('slug', 'my-very-own-thing'))
    const page = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    page.assertStatus(200)
  })
})
