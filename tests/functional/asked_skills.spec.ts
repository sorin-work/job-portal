import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import CandidateSkill from '#models/candidate_skill'
import type Company from '#models/company'
import type Job from '#models/job'
import SkillTestAttempt from '#models/skill_test_attempt'
import Tag from '#models/tag'
import type User from '#models/user'
import type { AskedSkill, OftenAsked, TestHint } from '#domain/asked_skills'
import type { Match } from '#domain/matching'
import { PROFILE_LIMITS, makeSnapshot } from '#domain/profile'
import { addExperience, addSkill, loadStructuredProfile } from '#services/profile_service'
import { addQuestions, createTest } from '#services/skill_bank_service'
import { createApplication, createCompany, createJob, createUser } from '#tests/helpers'

type Asks = Record<string, { required?: boolean; min_years?: number }>
type Asked = Array<AskedSkill & { test: (TestHint & { id: number }) | null }>
type JobProps = { job: { match: Match | null; asked: Asked | null; applicationId: number | null } }
type SavedProps = { often: { emptyProfile: true } | ({ emptyProfile: false } & OftenAsked) | null }

async function advert(
  company: Company,
  skills: Asks,
  overrides: Parameters<typeof createJob>[1] = {}
) {
  const job = await createJob(company, overrides)
  const tags = await Tag.findOrCreateMany(Object.keys(skills))
  await job
    .related('tags')
    .attach(Object.fromEntries(tags.map((tag, i) => [tag.id, Object.values(skills)[i]])))
  return job
}

async function candidateWith(skills: Record<string, number | null>) {
  const user = await createUser()
  for (const [name, years] of Object.entries(skills)) await addSkill(user.id, { name, years })
  return user
}

async function propsOf<T>(client: ApiClient, user: User | null, url: string) {
  const request = client.get(url).withInertia()
  if (user) request.loginAs(user)
  const response = await request
  response.assertStatus(200)
  return response.inertiaProps as T
}

async function askedOf(client: ApiClient, user: User | null, job: Job) {
  const props = await propsOf<JobProps>(client, user, job.path)
  return props.job.asked
}

const standings = (asked: Asked | null) => asked?.map((skill) => [skill.name, skill.standing])

const save = (user: User, ...jobs: Job[]) =>
  db
    .table('saved_jobs')
    .multiInsert(jobs.map((job) => ({ user_id: user.id, job_id: job.id, created_at: new Date() })))

const must = { required: true }

test.group('Asked skills: on an advert', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('candidates read the reasons the company reads', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const adverts = [
      await advert(company, { 'Go': must, 'Kafka': must, 'C++': {} }),
      await advert(company, { Go: { ...must, min_years: 5 }, SQL: { min_years: 2 } }),
      await advert(company, { Go: {}, Rust: {} }, { seniority: 'senior', remotePolicy: 'remote' }),
      await advert(company, { Cooking: must }, { seniority: 'junior' }),
      await advert(company, {}),
    ]
    const people = [
      await candidateWith({ go: 2, SQL: null }),
      await candidateWith({ 'Go': 9, 'kafka': 1, 'c++': 1 }),
      await candidateWith({ Baking: 20 }),
      await createUser(),
    ]
    await addExperience(people[1].id, { title: 'Dev', company: 'Inn', startMonth: '2020-01' })

    for (const user of people) {
      for (const job of adverts) {
        const own = await propsOf<JobProps>(client, user, job.path)
        const application = await createApplication(job, user)
        const copy = makeSnapshot(await loadStructuredProfile(user.id))
        await application.merge({ profileSnapshot: copy }).save()
        const { application: read } = await propsOf<{ application: { match: Match } }>(
          client,
          owner,
          `/employer/applications/${application.id}`
        )

        if (!read.match.known) {
          assert.isFalse(own.job.match!.known)
          assert.isNull(own.job.asked)
          continue
        }
        assert.deepEqual(own.job.match, read.match)
        // And the list is nothing but those reasons, skill by skill.
        const { reasons } = read.match
        const named = (standing: string) =>
          own.job.asked!.filter((skill) => skill.standing === standing).map((skill) => skill.name)
        assert.sameMembers(
          named('not_in_profile'),
          reasons.flatMap((reason) => (reason.type === 'skills' ? reason.missing : []))
        )
        assert.sameMembers(
          named('years'),
          reasons.flatMap((reason) => (reason.type === 'skill_years' ? [reason.skill] : []))
        )
      }
    }
  }).timeout(60_000)

  test('is there for candidates who can still apply, and for nobody else', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await advert(company, { Go: { ...must, min_years: 3 }, SQL: must })
    const user = await candidateWith({ Go: 1 })
    const asked = await askedOf(client, user, job)
    assert.deepEqual(standings(asked), [
      ['Go', 'years'],
      ['SQL', 'not_in_profile'],
    ])
    assert.notMatch(JSON.stringify(asked), /score|percent/)

    for (const other of [null, owner, await createUser({ role: 'admin' }), await createUser()]) {
      assert.isNull(await askedOf(client, other, job))
    }
    for (const status of ['new', 'withdrawn'] as const) {
      const applied = await candidateWith({ Go: 1 })
      await createApplication(job, applied, status)
      assert.isNull(await askedOf(client, applied, job))
    }
    await job.merge({ status: 'closed' }).save()
    assert.isNull(await askedOf(client, user, job))
  })

  test('says where a skill test stands, to the candidate only', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await advert(company, { Go: must, SQL: must, Rust: must })
    const banks = new Map<string, number>()
    for (const name of ['Go', 'SQL', 'Rust']) {
      const bank = await createTest({
        name,
        enabled: true,
        questionCount: 5,
        minutes: 10,
        passPercent: 60,
      })
      const options = [
        { text: 'Yes', right: true },
        { text: 'No', right: false },
      ]
      await addQuestions(
        bank.id,
        Array.from({ length: 5 }, (_, i) => ({ prompt: `Question ${i}?`, options }))
      )
      banks.set(name, bank.id)
    }
    const user = await candidateWith({ Go: 2, SQL: 2 })
    const result = (name: string, status: 'passed' | 'failed', daysAgo: number) => {
      const finishedAt = DateTime.now().minus({ days: daysAgo })
      return SkillTestAttempt.create({
        userId: user.id,
        skillTestId: banks.get(name)!,
        status,
        startedAt: finishedAt,
        endsAt: finishedAt,
        finishedAt,
        questionIds: [1, 2, 3, 4, 5],
        needed: 3,
        correct: status === 'passed' ? 4 : 1,
        validUntil: status === 'passed' ? finishedAt.plus({ years: 1 }) : null,
      })
    }
    const states = async () => {
      const asked = await askedOf(client, user, job)
      return Object.fromEntries(asked!.map((skill) => [skill.name, skill.test?.state ?? null]))
    }

    assert.deepEqual(await states(), { Go: 'open', SQL: 'open', Rust: null })
    const failed = await result('Go', 'failed', 3)
    await result('SQL', 'passed', 400)
    await result('Rust', 'passed', 5)
    assert.deepEqual(await states(), { Go: 'later', SQL: 'again', Rust: 'not_on_profile' })

    // It is their own business: the company reads what it read before.
    const application = await createApplication(job, user)
    const copy = makeSnapshot(await loadStructuredProfile(user.id))
    await application.merge({ profileSnapshot: copy }).save()
    const url = `/employer/applications/${application.id}`
    const page = await client.get(url).withInertia().loginAs(owner)
    assert.notMatch(JSON.stringify(page.inertiaProps), /"asked"|testPassed|"type":"tests"/)
    await application.delete()

    await failed.merge({ finishedAt: DateTime.now().minus({ days: 31 }) }).save()
    const renewed = await result('SQL', 'passed', 1)
    assert.deepEqual(await states(), { Go: 'again', SQL: 'not_shown', Rust: 'not_on_profile' })
    await renewed.merge({ shownAt: DateTime.now() }).save()
    const shown = await askedOf(client, user, job)
    const sql = shown!.find((skill) => skill.name === 'SQL')!
    assert.isTrue(sql.tested)
    assert.isNull(sql.test)
  })

  test('costs a guest no query, and a candidate one where nothing can be tested', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await advert(company, { Go: must, SQL: must })
    const user = await candidateWith({ Go: 1 })
    const queries: string[] = []
    const note = ({ sql }: { sql: string }) => queries.push(sql)
    const knex = db.connection().getWriteClient()
    knex.on('query', note)
    const ran = async (viewer: User | null) => {
      queries.length = 0
      await askedOf(client, viewer, job)
      return queries.filter((sql) => /skill_test|candidate_|saved_jobs/.test(sql))
    }
    try {
      assert.isEmpty(await ran(null))
      assert.isNotEmpty(queries)
      const own = await ran(user)
      assert.lengthOf(
        own.filter((sql) => sql.includes('from "skill_tests"')),
        1
      )
    } finally {
      knex.off('query', note)
    }
  })
})

test.group('Asked skills: from the advert to the profile and back', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const post = (client: ApiClient, user: User, url: string, body: object = {}) =>
    client.post(url).loginAs(user).withCsrfToken().redirects(0).json(body)

  test('adds the skill under the name of the advert', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await advert(company, { 'C++': { ...must, min_years: 3 }, 'Go': must })
    const user = await candidateWith({ Go: 1 })
    const url = `/profile/asked-skills/c-plus-plus?advert=${job.id}`

    const page = await propsOf<object>(client, user, url)
    assert.deepInclude(page, {
      name: 'C++',
      minYears: 3,
      entry: null,
      advert: { title: job.title, company: company.name, path: job.path },
    })
    const added = await post(client, user, url, { years: 1 })
    added.assertStatus(302)
    added.assertHeader('location', job.path)
    assert.deepEqual(standings(await askedOf(client, user, job)), [
      ['C++', 'years'],
      ['Go', 'shown'],
    ])

    // Again, now for the years, and as somebody who came from the company's site.
    const again = await post(client, user, `${url}&via=site`, { years: 4, level: 2 })
    again.assertHeader('location', `${job.path}?via=site`)
    const { skills } = await loadStructuredProfile(user.id)
    assert.lengthOf(skills, 2)
    assert.deepInclude(
      skills.find((skill) => skill.slug === 'c-plus-plus')!,
      {
        name: 'C++',
        years: 4,
        level: 2,
      }
    )
    assert.deepEqual(standings(await askedOf(client, user, job)), [
      ['C++', 'shown'],
      ['Go', 'shown'],
    ])
  })

  test('keeps the spelling the profile has', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await advert(company, { 'Node.js': { ...must, min_years: 3 } })
    const user = await candidateWith({ 'node JS': 1 })
    await post(client, user, `/profile/asked-skills/node-js?advert=${job.id}`, { years: 3 })
    const { skills } = await loadStructuredProfile(user.id)
    assert.deepEqual(
      skills.map((skill) => [skill.name, skill.years]),
      [['node JS', 3]]
    )
  })

  test('only knows skills of open adverts, and only candidates', async ({ client }) => {
    const { company, owner } = await createCompany()
    const job = await advert(company, { Go: must })
    const draft = await advert(company, { Go: must }, { status: 'draft' })
    // A word that only stands on somebody's profile is not confirmed here.
    await candidateWith({ 'Secret craft': 1 })
    const user = await createUser()
    await save(user, job, draft)
    for (const url of [
      `/profile/asked-skills/secret-craft?advert=${job.id}`,
      '/profile/asked-skills/secret-craft',
      `/profile/asked-skills/go?advert=${draft.id}`,
      '/profile/asked-skills/go?advert=',
      '/profile/asked-skills/go?advert=1&advert=2',
      '/profile/asked-skills/go?advert=//example.com',
    ]) {
      const page = await client.get(url).loginAs(user)
      page.assertStatus(404)
      const sent = await post(client, user, url)
      sent.assertStatus(404)
    }
    const employer = await client
      .get(`/profile/asked-skills/go?advert=${job.id}`)
      .loginAs(owner)
      .redirects(0)
    employer.assertStatus(403)
    const guest = await client.get(`/profile/asked-skills/go?advert=${job.id}`).redirects(0)
    guest.assertStatus(302)
  })

  test('says why it was not saved', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await advert(company, { Go: must })
    const user = await createUser()
    const url = `/profile/asked-skills/go?advert=${job.id}`
    const wrong = await post(client, user, url, { years: 'many' })
    assert.include(
      Object.keys(wrong.flashMessage('inputErrorsBag') as Record<string, string[]>),
      'years'
    )
    const tags = await Tag.findOrCreateMany(
      Array.from({ length: PROFILE_LIMITS.skills }, (_, i) => `Skill ${i}`)
    )
    await CandidateSkill.createMany(
      tags.map((tag) => ({
        userId: user.id,
        tagId: tag.id,
        name: tag.name,
        source: 'manual' as const,
      }))
    )
    const full = await post(client, user, url)
    assert.match(JSON.stringify(full.flashMessages()), /holds up to 50 skills/)
  })

  test('the profile leads back to an open advert and to nothing else', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await advert(company, { Go: must })
    const user = await createUser()
    const back = async (query: string) => {
      const url = `/profile${query}`
      const { advert: shown } = await propsOf<{ advert: object | null }>(client, user, url)
      return shown
    }
    assert.deepEqual(await back(`?advert=${job.id}&via=site`), {
      title: job.title,
      company: company.name,
      path: `${job.path}?via=site`,
    })
    assert.isNull(await back(''))
    assert.isNull(await back('?advert=https://example.com'))
    await job.merge({ hiddenAt: DateTime.now() }).save()
    assert.isNull(await back(`?advert=${job.id}`))
  })
})

test.group('Asked skills: over the saved adverts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('counts open ones, by tag and not by spelling', async ({ client, assert }) => {
    const { company } = await createCompany()
    const { company: suspended } = await createCompany()
    const user = await candidateWith({ Go: 1 })
    const often = async () => {
      const props = await propsOf<SavedProps>(client, user, '/saved')
      return props.often
    }

    await save(
      user,
      await advert(company, { 'Node.js': must, 'Go': must, 'Kafka': {} }),
      await advert(company, { 'node js': {}, 'Kafka': must }),
      await advert(company, {}),
      await advert(company, { Rust: must, Kafka: must }, { status: 'closed' }),
      await advert(suspended, { Rust: must })
    )
    const hidden = await advert(company, { Rust: must })
    await hidden.merge({ hiddenAt: DateTime.now() }).save()
    await suspended.merge({ suspendedAt: DateTime.now() }).save()
    await save(user, hidden)
    assert.isNull(await often())

    await save(user, await advert(company, { NODE_JS: must, Rust: must }))
    assert.deepEqual(await often(), {
      emptyProfile: false,
      adverts: 3,
      skills: [
        { slug: 'node-js', name: 'Node.js', adverts: 3 },
        { slug: 'kafka', name: 'Kafka', adverts: 2 },
      ],
    })

    // Each of them can be added from there, and leads back.
    const added = await client
      .post('/profile/asked-skills/kafka')
      .loginAs(user)
      .withCsrfToken()
      .redirects(0)
      .json({})
    added.assertHeader('location', '/saved')
    const after = await often()
    assert.isFalse(after!.emptyProfile)
    assert.notInclude(JSON.stringify(after), 'Kafka')
  })

  test('an empty profile gets a word and no list', async ({ client, assert }) => {
    const { company } = await createCompany()
    const user = await createUser()
    for (let i = 0; i < 3; i++) await save(user, await advert(company, { Go: must }))
    const { often } = await propsOf<SavedProps>(client, user, '/saved')
    assert.deepEqual(often, { emptyProfile: true })
  })
})
