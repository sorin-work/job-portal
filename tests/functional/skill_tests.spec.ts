import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import Application from '#models/application'
import AuditLog from '#models/audit_log'
import SkillTest from '#models/skill_test'
import SkillTestAttempt from '#models/skill_test_attempt'
import SkillTestQuestion from '#models/skill_test_question'
import Tag from '#models/tag'
import TalentProfile from '#models/talent_profile'
import type User from '#models/user'
import { deleteAccount } from '#services/account_deletion'
import { addSkill, loadStructuredProfile } from '#services/profile_service'
import { addQuestions, createTest } from '#services/skill_bank_service'
import { closeOverdueAttempts } from '#services/skill_test_service'
import { saveTalentSettings, switchOff, switchOn } from '#services/talent_service'
import { createCompany, createJob, createUser } from '#tests/helpers'

/** Marks right answers, so that a leak of them can be searched for. */
const question = (index: number) => ({
  prompt: `Question ${index}?`,
  options: [
    { text: `A${index}`, right: true },
    { text: `B${index}`, right: index % 2 === 0 },
    { text: `C${index}`, right: false },
  ],
})

async function createBank(name = 'Go', size = 10) {
  const bank = await createTest({
    name,
    enabled: true,
    questionCount: 5,
    minutes: 10,
    passPercent: 60,
  })
  await addQuestions(
    bank.id,
    Array.from({ length: size }, (_, index) => question(index))
  )
  return bank
}

async function inertiaProps<T>(client: ApiClient, user: User, url: string) {
  const response = await client.get(url).loginAs(user).withInertia()
  response.assertStatus(200)
  return response.inertiaProps as T
}

type TestInfo = {
  id: number
  running: boolean
  startFrom: string | null
  validUntil: string | null
  shown: boolean
  results: Array<{ status: string; correct: number }>
}
type PageProps = {
  test: TestInfo
  attempt: {
    id: number
    secondsLeft: number
    questions: Array<{ prompt: string; options: string[]; several: boolean; chosen: number[] }>
  } | null
}

async function start(client: ApiClient, user: User, bank: SkillTest) {
  const response = await client
    .post(`/skill-tests/${bank.id}/start`)
    .loginAs(user)
    .withCsrfToken()
    .redirects(0)
  response.assertStatus(302)
  return SkillTestAttempt.query()
    .where({ user_id: user.id, skill_test_id: bank.id })
    .orderBy('id', 'desc')
    .first()
}

const send = (
  client: ApiClient,
  user: User,
  attempt: SkillTestAttempt,
  answers: Array<{ question: number; choices: number[] }>,
  end: 'answers' | 'finish' = 'answers'
) =>
  client
    .post(`/skill-tests/attempts/${attempt.id}/${end}`)
    .loginAs(user)
    .withCsrfToken()
    .header('accept', 'application/json')
    .json({ answers })

const rightAnswers = (attempt: SkillTestAttempt, count = 5) =>
  attempt
    .questions!.slice(0, count)
    .map(({ right }, index) => ({ question: index, choices: right }))

const show = (client: ApiClient, user: User, bank: SkillTest, shown: boolean) =>
  client
    .put(`/skill-tests/${bank.id}/shown`)
    .loginAs(user)
    .withCsrfToken()
    .redirects(0)
    .json({ shown })

async function pass(client: ApiClient, user: User, bank: SkillTest) {
  const attempt = await start(client, user, bank)
  const response = await send(client, user, attempt!, rightAnswers(attempt!), 'finish')
  response.assertStatus(200)
  return attempt!.refresh()
}

async function fail(client: ApiClient, user: User, bank: SkillTest) {
  const attempt = await start(client, user, bank)
  const response = await send(client, user, attempt!, [], 'finish')
  response.assertStatus(200)
  return attempt!.refresh()
}

const moveBack = (attempt: SkillTestAttempt, minutes: number) =>
  attempt
    .merge({
      startedAt: attempt.startedAt.minus({ minutes }),
      endsAt: attempt.endsAt.minus({ minutes }),
    })
    .save()

test.group('Skill tests: taking one', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('the page never holds the right answers', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await createUser()
    const attempt = await start(client, user, bank)
    const page = await inertiaProps<PageProps>(client, user, `/skill-tests/${bank.id}`)
    assert.equal(page.attempt!.id, attempt!.id)
    assert.approximately(page.attempt!.secondsLeft, 600, 5)
    assert.lengthOf(page.attempt!.questions, 5)
    for (const shown of page.attempt!.questions) {
      assert.sameMembers(Object.keys(shown), ['prompt', 'options', 'several', 'chosen'])
      assert.isTrue(shown.options.every((option) => typeof option === 'string'))
    }

    const saved = await send(client, user, attempt!, [{ question: 0, choices: [0] }])
    assert.deepEqual(saved.body(), { over: false })
    const ended = await send(client, user, attempt!, rightAnswers(attempt!), 'finish')
    assert.deepEqual(ended.body(), { over: true })
    const after = await inertiaProps<PageProps>(client, user, `/skill-tests/${bank.id}`)
    assert.isNull(after.attempt)
    assert.deepInclude(after.test.results[0], { status: 'passed', correct: 5 })
    // Neither the questions nor the answers are kept.
    await attempt!.refresh()
    assert.isNull(attempt!.questions)
    assert.isNull(attempt!.answers)
  })

  test('a reload goes on with the same questions and answers', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await createUser()
    const attempt = await start(client, user, bank)
    await moveBack(attempt!, 4)
    await send(client, user, attempt!, [{ question: 2, choices: [1] }])
    const before = await inertiaProps<PageProps>(client, user, `/skill-tests/${bank.id}`)
    await start(client, user, bank)
    const again = await inertiaProps<PageProps>(client, user, `/skill-tests/${bank.id}`)
    assert.deepEqual(again.attempt!.questions, before.attempt!.questions)
    assert.deepEqual(again.attempt!.questions[2].chosen, [1])
    assert.approximately(again.attempt!.secondsLeft, 360, 5)
    assert.lengthOf(await SkillTestAttempt.all(), 1)
  })

  test('the server keeps the clock', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await createUser()
    const attempt = await start(client, user, bank)
    await send(client, user, attempt!, rightAnswers(attempt!, 2))
    await moveBack(attempt!, 11)
    const late = await send(client, user, attempt!, rightAnswers(attempt!), 'finish')
    assert.deepEqual(late.body(), { over: true })
    await attempt!.refresh()
    assert.equal(attempt!.correct, 2)
    assert.equal(attempt!.status, 'interrupted')
    assert.equal(+attempt!.finishedAt!, +attempt!.endsAt)
  })

  test('a lost connection costs one try only the second time', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await createUser()
    const first = await start(client, user, bank)
    await moveBack(first!, 11)
    assert.equal(await closeOverdueAttempts(), 1)
    let page = await inertiaProps<PageProps>(client, user, `/skill-tests/${bank.id}`)
    assert.equal(page.test.results[0].status, 'interrupted')
    assert.isNull(page.test.startFrom)

    const second = await start(client, user, bank)
    assert.isEmpty(second!.questionIds.filter((id) => first!.questionIds.includes(id)))
    await moveBack(second!, 11)
    page = await inertiaProps<PageProps>(client, user, `/skill-tests/${bank.id}`)
    assert.equal(page.test.results[0].status, 'failed')
    assert.isNotNull(page.test.startFrom)
  })

  test('answers that were saved in time are enough to pass', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await createUser()
    const attempt = await start(client, user, bank)
    await send(client, user, attempt!, rightAnswers(attempt!, 3))
    await moveBack(attempt!, 11)
    await closeOverdueAttempts()
    await attempt!.refresh()
    assert.equal(attempt!.status, 'passed')
  })

  test('again after thirty days, with other questions', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await createUser()
    const first = await fail(client, user, bank)
    assert.equal(first.status, 'failed')
    await start(client, user, bank)
    assert.lengthOf(await SkillTestAttempt.all(), 1)

    await first.merge({ finishedAt: DateTime.now().minus({ days: 30, minutes: 1 }) }).save()
    const second = await start(client, user, bank)
    assert.equal(second!.status, 'running')
    assert.isEmpty(second!.questionIds.filter((id) => first.questionIds.includes(id)))
  })

  test('a passed test cannot be taken again until it runs out', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await createUser()
    const attempt = await pass(client, user, bank)
    assert.equal(
      attempt.validUntil!.toISODate(),
      attempt.finishedAt!.plus({ years: 1 }).toISODate()
    )
    await start(client, user, bank)
    assert.lengthOf(await SkillTestAttempt.all(), 1)
  })

  test('one test at a time', async ({ client, assert }) => {
    const user = await createUser()
    await start(client, user, await createBank('Go'))
    assert.isNull(await start(client, user, await createBank('Rust')))
  })

  test('an edited or retired question stays as it was in a running test', async ({
    client,
    assert,
  }) => {
    const bank = await createBank('Go', 5)
    const user = await createUser()
    const attempt = await start(client, user, bank)
    await SkillTestQuestion.query().update({ prompt: 'Changed', retired_at: new Date() })
    await bank.merge({ enabled: false }).save()
    const page = await inertiaProps<PageProps>(client, user, `/skill-tests/${bank.id}`)
    assert.isTrue(page.attempt!.questions.every((shown) => shown.prompt.startsWith('Question')))
    await send(client, user, attempt!, rightAnswers(attempt!), 'finish')
    await attempt!.refresh()
    assert.equal(attempt!.status, 'passed')
  })

  test('a test without enough questions is not offered', async ({ client, assert }) => {
    const bank = await createBank('Go', 4)
    const user = await createUser()
    assert.isNull(await start(client, user, bank))
    const page = await inertiaProps<{ tests: unknown[] }>(client, user, '/skill-tests')
    assert.isEmpty(page.tests)
  })

  test('is only for the candidate who takes it', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await createUser()
    const attempt = await start(client, user, bank)
    const other = await send(client, await createUser(), attempt!, rightAnswers(attempt!), 'finish')
    other.assertStatus(404)
    await attempt!.refresh()
    assert.equal(attempt!.status, 'running')

    const { owner } = await createCompany()
    const employer = await client.get(`/skill-tests/${bank.id}`).loginAs(owner).redirects(0)
    assert.notEqual(employer.status(), 200)
    const unverified = await createUser({ verified: false })
    assert.isNull(await start(client, unverified, bank))
  })

  test('refuses answers that do not fit', async ({ client }) => {
    const bank = await createBank()
    const user = await createUser()
    const attempt = await start(client, user, bank)
    for (const answer of [
      { question: 5, choices: [0] },
      { question: 0, choices: [3] },
      { question: 0, choices: [-1] },
    ]) {
      const response = await send(client, user, attempt!, [answer])
      response.assertStatus(422)
    }
  })
})

test.group('Skill tests: what others see', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function apply(client: ApiClient, user: User) {
    const { company, owner } = await createCompany()
    const job = await createJob(company, { seniority: 'junior' })
    const tags = await Tag.findOrCreateMany(['Go', 'Kafka'])
    await job.related('tags').attach(tags.map((tag) => tag.id))
    const response = await client
      .post(`${job.path}/apply`)
      .loginAs(user)
      .withCsrfToken()
      .redirects(0)
      .file('cv', 'tests/fixtures/cv.pdf')
    response.assertStatus(302)
    const application = await Application.findByOrFail('candidate_id', user.id)
    return { job, owner, application }
  }
  /** Everything about a candidate that can reach a company, as one text. */
  async function seenByCompany(client: ApiClient, user: User) {
    const { job, owner, application } = await apply(client, user)
    await saveTalentSettings(user, { country: null, showEmployers: false })
    await switchOn(user)
    const { publicId } = await TalentProfile.findByOrFail('user_id', user.id)
    const pages: unknown[] = [application.profileSnapshot]
    for (const url of [
      `/employer/applications/${application.id}`,
      `/employer/jobs/${job.id}/applicants?sort=match`,
      '/employer/talent?skills=Go',
      `/employer/talent/${publicId}`,
    ]) {
      const {
        application: one,
        applications,
        candidate,
        candidates,
      } = await inertiaProps<Record<string, unknown>>(client, owner, url)
      pages.push({ one, applications, candidate, candidates })
    }
    const own = await inertiaProps<{ job: { match: unknown } }>(client, user, job.path)
    pages.push(own.job.match)
    const text = JSON.stringify(pages)
      .replaceAll(publicId, 'ID')
      .replaceAll(user.fullName, 'NAME')
      .replaceAll(user.email, 'MAIL')
      .replace(/"(id|jobId|tagId|by|at|createdAt|appliedAt|url|cv)":("[^"]*"|\d+|\{[^}]*\})/g, '')
    // The next one is compared alone.
    await switchOff(user)
    return { text, application, owner, job }
  }

  async function goDeveloper() {
    const user = await createUser()
    await addSkill(user.id, { name: 'Go', years: 3 })
    return user
  }

  test('failed, cut off and kept private look exactly like never taken', async ({
    client,
    assert,
  }) => {
    const bank = await createBank()
    const never = await seenByCompany(client, await goDeveloper())
    assert.include(never.text, '"score":50')
    const looksLikeNever = async (user: User) => {
      const { text } = await seenByCompany(client, user)
      assert.equal(text, never.text)
    }

    const failed = await goDeveloper()
    await fail(client, failed, bank)
    const refused = await show(client, failed, bank, true)
    refused.assertStatus(302)
    await looksLikeNever(failed)

    const cutOff = await goDeveloper()
    await moveBack((await start(client, cutOff, bank))!, 11)
    await closeOverdueAttempts()
    await looksLikeNever(cutOff)

    const kept = await goDeveloper()
    await pass(client, kept, bank)
    await looksLikeNever(kept)

    const expired = await goDeveloper()
    const old = await pass(client, expired, bank)
    await show(client, expired, bank, true)
    await old.merge({ validUntil: DateTime.now().minus({ minutes: 1 }) }).save()
    await looksLikeNever(expired)
  })

  test('a pass that is shown reaches applications, the pool and the match', async ({
    client,
    assert,
  }) => {
    const bank = await createBank()
    const user = await goDeveloper()
    await pass(client, user, bank)
    await show(client, user, bank, true)
    const month = DateTime.utc().toFormat('yyyy-MM')
    const { text, application } = await seenByCompany(client, user)
    assert.equal(application.profileSnapshot!.skills[0].testPassed, month)
    assert.include(text, '"score":56')
    assert.include(text, '{"type":"tests","skills":["Go"]}')
    assert.include(text, '"testPassed":true')
  })

  test('the application keeps its copy, everything else follows the switch', async ({
    client,
    assert,
  }) => {
    const bank = await createBank()
    const user = await goDeveloper()
    await pass(client, user, bank)
    await show(client, user, bank, true)
    const { application, job, owner } = await seenByCompany(client, user)

    await show(client, user, bank, false)
    const { skills } = await loadStructuredProfile(user.id)
    assert.notProperty(skills[0], 'testPassed')
    const own = await inertiaProps<{ job: { match: { score: number } } }>(client, user, job.path)
    assert.equal(own.job.match.score, 50)
    const detail = await inertiaProps<{
      application: { match: { score: number }; profile: { skills: Array<{ testPassed?: string }> } }
    }>(client, owner, `/employer/applications/${application.id}`)
    assert.equal(detail.application.match.score, 56)
    assert.isString(detail.application.profile.skills[0].testPassed)
  })

  test('a renewal that fails leaves the shown result alone', async ({ client, assert }) => {
    const bank = await createBank()
    const user = await goDeveloper()
    const passed = await pass(client, user, bank)
    await show(client, user, bank, true)
    await passed
      .merge({
        finishedAt: DateTime.now().minus({ days: 340 }),
        validUntil: DateTime.now().plus({ days: 25 }),
      })
      .save()
    await fail(client, user, bank)
    const { skills } = await loadStructuredProfile(user.id)
    assert.isString(skills[0].testPassed)
  })

  test('the database refuses to show anything but a pass', async ({ client, assert }) => {
    const attempt = await fail(client, await createUser(), await createBank())
    await assert.rejects(() =>
      db.transaction((trx) =>
        trx.from('skill_test_attempts').where('id', attempt.id).update({ shown_at: new Date() })
      )
    )
  })

  test('nothing about a result is in the audit log or on the admin pages', async ({
    client,
    assert,
  }) => {
    const bank = await createBank()
    const admin = await createUser({ role: 'admin' })
    const pages = ['/admin/skill-tests', `/admin/skill-tests/${bank.id}`]
    const read = () =>
      Promise.all(pages.map((url) => inertiaProps<Record<string, unknown>>(client, admin, url)))
    const pick = (all: Array<Record<string, unknown>>) =>
      all.map(({ test: bankTest, tests, questions }) => ({ bankTest, tests, questions }))
    const before = pick(await read())
    await fail(client, await createUser(), bank)
    assert.deepEqual(pick(await read()), before)
    assert.isEmpty(await AuditLog.all())
  })

  test('attempts go with the account', async ({ client, assert }) => {
    const user = await goDeveloper()
    await fail(client, user, await createBank())
    await deleteAccount(user)
    assert.isEmpty(await SkillTestAttempt.all())
  })
})

test.group('Skill tests: the banks', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const rules = { questionCount: 5, minutes: 10, passPercent: 70, enabled: true }

  test('is for admins only', async ({ client, assert }) => {
    const bank = await createBank()
    const { owner } = await createCompany()
    for (const user of [owner, await createUser()]) {
      const page = await client.get(`/admin/skill-tests/${bank.id}`).loginAs(user).redirects(0)
      page.assertStatus(404)
      const post = await client
        .post('/admin/skill-tests')
        .loginAs(user)
        .withCsrfToken()
        .redirects(0)
        .json({ name: 'Rust', ...rules })
      post.assertStatus(404)
    }
    assert.lengthOf(await SkillTest.all(), 1)
  })

  test('adds, edits and retires, with an entry in the audit log', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const request = (method: 'post' | 'put', url: string, data: object = {}) =>
      client[method](`/admin/skill-tests${url}`)
        .loginAs(admin)
        .withCsrfToken()
        .redirects(0)
        .json(data)
    await request('post', '', { name: 'C++', ...rules })
    const bank = await SkillTest.firstOrFail()
    assert.equal(bank.slug, 'c-plus-plus')
    await request('post', '', { name: 'c++', ...rules })
    assert.lengthOf(await SkillTest.all(), 1)
    // Results belong to the skill.
    await request('put', `/${bank.id}`, { name: 'C', ...rules })
    await request('put', `/${bank.id}`, { name: 'C ++', ...rules, minutes: 20 })
    await bank.refresh()
    assert.include(bank.$attributes, { name: 'C ++', minutes: 20 })

    await request('post', `/${bank.id}/questions`, question(1))
    await request('post', `/${bank.id}/questions`, { ...question(1), prompt: 'question  1?' })
    await request('post', `/${bank.id}/questions`, { prompt: 'No answers?', options: [] })
    const [added, ...more] = await SkillTestQuestion.all()
    assert.isEmpty(more)
    await request('put', `/${bank.id}/questions/${added.id}`, question(2))
    await request('post', `/${bank.id}/questions/${added.id}/retire`)
    await added.refresh()
    assert.equal(added.prompt, 'Question 2?')
    assert.isNotNull(added.retiredAt)
    await request('post', `/${bank.id}/questions/${added.id}/restore`)
    await added.refresh()
    assert.isNull(added.retiredAt)

    const actions = await AuditLog.query().orderBy('id')
    assert.deepEqual(
      actions.map((entry) => entry.action),
      [
        'admin.skill_test_create',
        'admin.skill_test_update',
        'admin.skill_question_add',
        'admin.skill_question_update',
        'admin.skill_question_retire',
        'admin.skill_question_restore',
      ]
    )
    assert.notInclude(JSON.stringify(actions), 'Question 2?')
  })

  test('imports a file as a whole or not at all', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const bank = await createBank('Go', 1)
    const upload = (text: string, filename = 'questions.txt') =>
      client
        .post(`/admin/skill-tests/${bank.id}/import`)
        .loginAs(admin)
        .withCsrfToken()
        .redirects(0)
        .file('file', Buffer.from(text), { filename })
    const good = '## New?\n- [x] yes\n- [ ] no\n'
    await upload(`${good}## Broken?\n- [ ] yes\n- [ ] no\n`)
    await upload(good, 'questions.pdf')
    assert.lengthOf(await SkillTestQuestion.all(), 1)

    // One the bank has is left alone.
    await upload(`${good}## question 0?\n- [ ] yes\n- [x] no\n`)
    const questions = await SkillTestQuestion.query().orderBy('id')
    assert.deepEqual(
      questions.map((row) => row.prompt),
      ['Question 0?', 'New?']
    )
    assert.isTrue(questions[0].options[0].right)
  })
})
