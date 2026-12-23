import { readdir, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import limiter from '@adonisjs/limiter/services/main'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient, ApiResponse } from '@japa/api-client'
import AuditLog from '#models/audit_log'
import CandidatePreference from '#models/candidate_preference'
import type Company from '#models/company'
import CompanyMember from '#models/company_member'
import Project from '#models/project'
import ProjectAgreement from '#models/project_agreement'
import ProjectDocument from '#models/project_document'
import ProjectEvent from '#models/project_event'
import ProjectPerson from '#models/project_person'
import ProjectStep from '#models/project_step'
import ProjectStepMark from '#models/project_step_mark'
import SkillTest from '#models/skill_test'
import SkillTestAttempt from '#models/skill_test_attempt'
import type User from '#models/user'
import StartDocumentsNotification from '#mails/start_documents_notification'
import StartNewsNotification from '#mails/start_news_notification'
import StartReminderNotification from '#mails/start_reminder_notification'
import { calendarDate } from '#domain/availability'
import { addDays } from '#domain/projects'
import type { StepKind, StepState } from '#domain/project_start'
import { deleteAccount } from '#services/account_deletion'
import { storageRoot } from '#services/cv_storage'
import { hashRecord } from '#services/offer_service'
import { closeProject } from '#services/project_places'
import { progressFor } from '#services/start_progress'
import { documentExists, storeDocument } from '#services/start_files'
import { tidyStart } from '#services/start_leftovers'
import { remindLateStarters } from '#services/start_reminders'
import { removeStep } from '#services/start_steps'
import { addQuestions, createTest } from '#services/skill_bank_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  removeCommitted,
} from '#tests/helpers'

const today = calendarDate()
const pdf = app.makePath('tests/fixtures', 'cv.pdf')
/** Text with the name of a PDF. */
const notPdf = app.makePath('tests/fixtures', 'fake.pdf')

function send(
  client: ApiClient,
  user: User,
  method: 'post' | 'put' | 'delete',
  url: string,
  body = {}
) {
  return client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)
}

/** By field, from the validator or from what the service refused. */
function errorsOf(response: ApiResponse): Record<string, string> {
  const { errorsBag, inputErrorsBag } = response.flashMessages() as Record<string, any>
  return { ...inputErrorsBag, ...errorsBag }
}

async function see(client: ApiClient, user: User, url: string) {
  const response = await client.get(url).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as any
}

type Setup = Awaited<ReturnType<typeof createStart>>

/** A project, and people with a place in it. */
async function createStart(count = 1, overrides: Partial<Project> = {}) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const project = await Project.create({
    companyId: company.id,
    title: 'Harbour',
    description: 'Eight weeks of building the new booking system.',
    places: 40,
    startsOn: addDays(today, 30),
    endsOn: addDays(today, 90),
    skills: [],
    revision: 1,
    ...overrides,
  })
  const people: Array<{ user: User; person: ProjectPerson; mine: string }> = []
  for (let i = 0; i < count; i++) {
    const user = await createUser({ fullName: `Applicant ${i + 1}` })
    const application = await createApplication(job, user, 'hired')
    const person = await ProjectPerson.create({
      projectId: project.id,
      candidateId: user.id,
      applicationId: application.id,
      status: 'placed',
      offers: 1,
      unanswered: 0,
    })
    people.push({ user, person, mine: `/project-places/${person.id}` })
  }
  const base = `/employer/projects/${project.id}/start`
  return { company, owner, job, project, people, base }
}

const BODY = 'Nothing of what you see here leaves the project.'

/** Past the service, for tests that are about something else. */
async function createStep(project: Project, kind: StepKind, overrides: Partial<ProjectStep> = {}) {
  const last = await ProjectStep.query().where('project_id', project.id).orderBy('id', 'desc')
  return ProjectStep.create({
    projectId: project.id,
    kind,
    title: `To ${kind}`,
    body: kind === 'read' || kind === 'sign' ? BODY : null,
    tickedBy: kind === 'todo' ? 'person' : null,
    position: last.length + 1,
    revision: 1,
    validFrom: 1,
    askedAt: DateTime.now(),
    ...overrides,
  })
}

async function createSkillTest() {
  const bank = await createTest({
    name: 'Go',
    enabled: true,
    questionCount: 5,
    minutes: 10,
    passPercent: 60,
  })
  await addQuestions(
    bank.id,
    Array.from({ length: 5 }, (_, index) => ({
      prompt: `Question ${index}?`,
      options: [
        { text: 'A', right: true },
        { text: 'B', right: false },
      ],
    }))
  )
  return bank
}

function createAttempt(
  user: User,
  bank: SkillTest,
  status: 'passed' | 'failed',
  shown = false,
  ago = 3
) {
  const at = DateTime.now().minus({ days: ago })
  return SkillTestAttempt.create({
    userId: user.id,
    skillTestId: bank.id,
    status,
    startedAt: at,
    endsAt: at.plus({ minutes: 10 }),
    finishedAt: at,
    questionIds: [],
    needed: 3,
    correct: status === 'passed' ? 5 : 1,
    validUntil: status === 'passed' ? at.plus({ days: 365 }) : null,
    shownAt: shown ? at : null,
  })
}

async function statesOf(person: ProjectPerson): Promise<StepState[]> {
  const { states } = await progressFor(person)
  return states
}

async function stateOf(person: ProjectPerson, index: number) {
  const states = await statesOf(person)
  return states[index]
}

async function isReady(person: ProjectPerson) {
  const { ready } = await progressFor(person)
  return ready
}

async function sign(
  client: ApiClient,
  { user, mine }: Setup['people'][number],
  step: ProjectStep,
  overrides: Record<string, unknown> = {}
) {
  const { agreement } = await see(client, user, `${mine}/steps/${step.id}`)
  return send(client, user, 'post', `${mine}/steps/${step.id}/sign`, {
    agree: true,
    name: 'A. Plicant',
    hash: agreement.hash,
    ...overrides,
  })
}

function handIn(
  client: ApiClient,
  { user, mine }: Setup['people'][number],
  step: ProjectStep,
  file = pdf,
  filename = 'proof.pdf'
) {
  return client
    .post(`${mine}/steps/${step.id}/document`)
    .file('document', file, { filename })
    .withCsrfToken()
    .loginAs(user)
    .redirects(0)
}

const documentOf = (person: ProjectPerson) =>
  ProjectDocument.query().where('person_id', person.id).firstOrFail()

function setup(group: any) {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    await limiter.clear()
    mail.fake()
    return () => mail.restore()
  })
}

test.group('Before the start: the way through', (group) => {
  setup(group)

  test('every kind of step, until somebody is ready', async ({ client, assert }) => {
    const { owner, project, people, base, company } = await createStart()
    const [one] = people
    const { user, person, mine } = one
    const bank = await createSkillTest()
    const forms = [
      { kind: 'read', title: 'House rules', body: `## Rules\n\n${BODY}` },
      { kind: 'sign', title: 'Confidentiality', body: BODY },
      { kind: 'test', title: 'Your Go', skillTestId: bank.id },
      { kind: 'document', title: 'Proof of insurance', body: 'One page is enough.' },
      { kind: 'todo', title: 'Install the client', tickedBy: 'person' },
      { kind: 'todo', title: 'Make an account', tickedBy: 'company' },
    ]
    const { mails } = mail.fake()
    for (const form of forms) {
      const response = await send(client, owner, 'post', `${base}/steps`, form)
      response.assertHeader('location', base)
    }
    // Only the first gave them something to do; then they were busy with it.
    mails.assertQueuedCount(StartNewsNotification, 1)
    const steps = await ProjectStep.query().where('project_id', project.id).orderBy('position')
    assert.lengthOf(steps, 6)
    const [read, toSign, , document, todo, ours] = steps

    const list = await see(client, user, mine)
    assert.equal(list.start.list.settled, 0)
    assert.deepEqual(
      list.start.list.steps.map((step: any) => step.state),
      ['todo', 'todo', 'todo', 'todo', 'todo', 'company']
    )

    const text = await see(client, user, `${mine}/steps/${read.id}`)
    assert.include(text.step.html, '<h2>Rules</h2>')
    await send(client, user, 'post', `${mine}/steps/${read.id}/read`, { revision: 1 })

    const signed = await sign(client, one, toSign)
    signed.assertHeader('location', mine)
    const agreement = await ProjectAgreement.findByOrFail('person_id', person.id)
    assert.equal(agreement.recordHash, hashRecord(agreement.record))
    assert.equal(agreement.signedName, 'A. Plicant')
    assert.deepInclude(JSON.parse(agreement.record), {
      company: company.name,
      project: 'Harbour',
      person: user.fullName,
      title: 'Confidentiality',
      version: 1,
    })
    for (const [viewer, url] of [
      [user, `${mine}/agreements/${agreement.id}`],
      [owner, `${base}/agreements/${agreement.id}`],
    ] as const) {
      const printed = await see(client, viewer, url)
      assert.include(printed.document.html, 'leaves the project')
      const record = await client.get(`${url}/record`).loginAs(viewer)
      assert.equal(record.text(), agreement.record)
    }

    // A test from before the project counts, once it is shown.
    await createAttempt(user, bank, 'passed', true, 100)

    const page = await handIn(client, one, document)
    page.assertHeader('location', `${mine}/steps/${document.id}`)
    mails.assertQueuedCount(StartDocumentsNotification, 1)
    await send(client, user, 'post', `${mine}/steps/${todo.id}/tick`, { done: true })
    assert.deepEqual(await statesOf(person), ['done', 'done', 'done', 'check', 'done', 'company'])

    const waiting = await see(client, owner, `${base}?show=waiting`)
    assert.deepEqual(waiting.counts, { all: 1, waiting: 1, open: 0, ready: 0 })
    assert.lengthOf(waiting.people, 1)
    const file = await documentOf(person)
    const download = await client.get(`${base}/documents/${file.id}`).loginAs(owner)
    download.assertHeader('content-type', 'application/pdf')
    download.assertHeader('x-content-type-options', 'nosniff')
    assert.include(download.header('content-disposition'), 'attachment; filename="proof.pdf"')
    await send(client, owner, 'post', `${base}/documents/${file.id}/check`, { accepted: true })
    await send(client, owner, 'post', `${base}/people/${person.id}/steps/${ours.id}/tick`, {
      done: true,
    })

    const ready = await see(client, owner, base)
    assert.isTrue(ready.people[0].ready)
    // It starts nothing: a person of the team does.
    assert.deepInclude(ready.people[0].work, { type: 'start', id: person.applicationId })
    const { total } = await db.from('engagements').count('* as total').first()
    assert.equal(Number(total), 0)
    const card = await see(client, owner, `/employer/projects/${project.id}`)
    assert.deepEqual(card.start, { steps: 6, placed: 1, ready: 1, waiting: 0 })
    const { start } = await see(client, user, mine)
    assert.isTrue(start.list.ready)
    const logged = await AuditLog.query().where('company_id', company.id).orderBy('id')
    assert.sameMembers(
      [...new Set(logged.map((entry) => entry.action))],
      ['project.step_add', 'project.step_tick', 'project.document_check']
    )
    assert.notInclude(JSON.stringify(logged.map((entry) => entry.meta)), user.fullName)
  })

  test('forms that miss something say what', async ({ client, assert }) => {
    const { owner, base, project } = await createStart()
    const wrong = async (body: Record<string, unknown>, field: string) => {
      const response = await send(client, owner, 'post', `${base}/steps`, body)
      const errors = errorsOf(response)
      assert.property(errors, field, JSON.stringify(body))
    }
    await wrong({ kind: 'read', title: 'Rules' }, 'body')
    await wrong({ kind: 'sign', title: 'Rules', body: '<!-- nothing -->' }, 'body')
    await wrong({ kind: 'test', title: 'Rules' }, 'skillTestId')
    await wrong({ kind: 'test', title: 'Rules', skillTestId: 2_000_000_000 }, 'skillTestId')
    await wrong({ kind: 'todo', title: 'Rules' }, 'tickedBy')
    await wrong({ kind: 'document', title: 'Proof', body: 'x'.repeat(1001) }, 'body')
    await wrong({ kind: 'dance', title: 'Proof' }, 'kind')
    await wrong({ kind: 'read', title: ' ', body: BODY }, 'title')
    assert.lengthOf(await ProjectStep.query().where('project_id', project.id), 0)
    for (let i = 0; i < 12; i++) await createStep(project, 'read')
    await wrong({ kind: 'read', title: 'One more', body: BODY }, 'title')
  })

  test('up and down', async ({ client, assert }) => {
    const { owner, base, project } = await createStart()
    const [a, b, c] = [
      await createStep(project, 'read'),
      await createStep(project, 'sign'),
      await createStep(project, 'document'),
    ]
    await send(client, owner, 'post', `${base}/steps/${c.id}/move`, { direction: 'up' })
    await send(client, owner, 'post', `${base}/steps/${a.id}/move`, { direction: 'up' })
    const page = await see(client, owner, base)
    assert.deepEqual(
      page.steps.map((step: any) => step.id),
      [a.id, c.id, b.id]
    )
  })

  test('a copy of a project has the list and nobody on it', async ({ client, assert }) => {
    const { owner, project, people } = await createStart()
    const step = await createStep(project, 'sign', { revision: 4, validFrom: 3 })
    await sign(client, people[0], step)
    await send(client, owner, 'post', `/employer/projects/${project.id}/copy`)
    const copy = await Project.query().orderBy('id', 'desc').firstOrFail()
    assert.notEqual(copy.id, project.id)
    const [copied] = await ProjectStep.query().where('project_id', copy.id)
    assert.deepInclude(copied.$attributes, { title: step.title, body: BODY, revision: 1 })
    assert.equal(copied.validFrom, 1)
    assert.lengthOf(await ProjectAgreement.query().where('project_id', copy.id), 0)
  })
})

test.group('Before the start: changes while people are half way', (group) => {
  setup(group)

  /** One is ready, one is half way. */
  async function halfWay(client: ApiClient) {
    const start = await createStart(2)
    const read = await createStep(start.project, 'read')
    const toSign = await createStep(start.project, 'sign')
    const [ready, half] = start.people
    for (const { user, mine } of start.people) {
      await send(client, user, 'post', `${mine}/steps/${read.id}/read`, { revision: 1 })
    }
    await sign(client, ready, toSign)
    return { ...start, read, toSign, ready, half }
  }

  test('a new step: the team decides about those who are ready', async ({ client, assert }) => {
    const { owner, base, ready, half } = await halfWay(client)
    const { mails } = mail.fake()
    const todo = { kind: 'todo', title: 'Fetch the badge', tickedBy: 'person' }
    const asked = await send(client, owner, 'post', `${base}/steps`, todo)
    assert.include(errorsOf(asked).forReady, 'One person is ready already')
    assert.lengthOf(await statesOf(ready.person), 2)

    await send(client, owner, 'post', `${base}/steps`, { ...todo, forReady: false })
    assert.deepEqual(await statesOf(ready.person), ['done', 'done', 'waived'])
    assert.deepEqual(await statesOf(half.person), ['done', 'todo', 'todo'])
    mails.assertNoneQueued()

    await send(client, owner, 'post', `${base}/steps`, { ...todo, title: 'Two', forReady: true })
    assert.deepEqual(await statesOf(ready.person), ['done', 'done', 'waived', 'todo'])
    mails.assertQueuedCount(StartNewsNotification, 1)
    mails.assertQueued(StartNewsNotification, ({ message }) => message.hasTo(ready.user.email))
  })

  test('another text: signed stays signed, and counts or not as the team says', async ({
    client,
    assert,
  }) => {
    const { owner, base, ready, half, toSign } = await halfWay(client)
    const url = `${base}/steps/${toSign.id}`
    const first = await ProjectAgreement.findByOrFail('person_id', ready.person.id)
    const change = (body: string, revision: number, again?: boolean) =>
      send(client, owner, 'put', url, { title: 'To sign', body, revision, again })

    const asked = await change('A better text.', 1)
    assert.include(errorsOf(asked).again, 'One person has signed')
    await toSign.refresh()
    assert.equal(toSign.body, BODY)

    await change('A better text.', 1, false)
    assert.equal(await stateOf(ready.person, 1), 'done')
    // Whoever has not signed yet signs the new one.
    const { agreement } = await see(client, half.user, `${half.mine}/steps/${toSign.id}`)
    assert.include(agreement.html, 'A better text.')

    const { mails } = mail.fake()
    await change('The best text.', 2, true)
    assert.equal(await stateOf(ready.person, 1), 'again')
    mails.assertQueuedCount(StartNewsNotification, 1)
    // A page that was open since before does not sign the new text.
    const old = await send(client, half.user, 'post', `${half.mine}/steps/${toSign.id}/sign`, {
      agree: true,
      name: 'Me',
      hash: agreement.hash,
    })
    old.assertFlashMessage(
      'error',
      'The text has changed since you opened the page. Please read it again.'
    )
    assert.equal(await stateOf(half.person, 1), 'todo')

    await sign(client, ready, toSign)
    assert.equal(await stateOf(ready.person, 1), 'done')
    const all = await ProjectAgreement.query().where('person_id', ready.person.id).orderBy('id')
    assert.deepEqual(
      all.map((one) => one.revision),
      [1, 3]
    )
    assert.equal(all[0].record, first.record)
    assert.include(all[0].record, 'leaves the project')
  })

  test('a form that is older than a colleague changes nothing', async ({ client, assert }) => {
    const { owner, base, read, toSign } = await halfWay(client)
    await read.merge({ revision: 2, body: 'Theirs.' }).save()
    const url = `${base}/steps/${read.id}`
    const mine = { title: 'To read', body: 'Mine.', revision: 1, again: true }
    const response = await send(client, owner, 'put', url, mine)
    assert.include(errorsOf(response).title, 'Somebody else in your team')
    await read.refresh()
    assert.equal(read.body, 'Theirs.')
    // Saving what is there already is no new version.
    await send(client, owner, 'put', `${base}/steps/${toSign.id}`, {
      title: toSign.title,
      body: toSign.body,
      revision: 1,
    })
    await toSign.refresh()
    assert.equal(toSign.revision, 1)
  })

  test('a removed step loses nothing that was signed', async ({ client, assert }) => {
    const { owner, base, ready, project, toSign } = await halfWay(client)
    const document = await createStep(project, 'document')
    await handIn(client, ready, document)
    const { fileKey } = await documentOf(ready.person)
    await send(client, owner, 'delete', `${base}/steps/${toSign.id}`)
    await send(client, owner, 'delete', `${base}/steps/${document.id}`)
    const [agreement] = await ProjectAgreement.query().where('project_id', project.id)
    assert.isNull(agreement.stepId)
    assert.include(agreement.record, 'leaves the project')
    assert.isFalse(await documentExists(fileKey!))
    const { agreements } = await see(client, owner, `${base}/agreements`)
    assert.deepInclude(agreements[0], { person: 'Applicant 1', onList: false, where: 'placed' })
    const mine = await see(client, ready.user, ready.mine)
    assert.deepEqual(
      mine.start.signed.map((one: any) => one.id),
      [agreement.id]
    )
    // Everybody is through with what is left of the list.
    assert.isTrue(await isReady(ready.person))
  })

  test('not needed from one person, and needed after all', async ({ client, assert }) => {
    const { owner, base, half, ready, project, toSign } = await halfWay(client)
    const url = (person: ProjectPerson) => `${base}/people/${person.id}/steps/${toSign.id}/waive`
    const document = await createStep(project, 'document')
    await handIn(client, half, document)
    const { fileKey } = await documentOf(half.person)
    await send(
      client,
      owner,
      'post',
      `${base}/people/${half.person.id}/steps/${document.id}/waive`,
      { waived: true }
    )
    assert.isFalse(await documentExists(fileKey!))
    await send(client, owner, 'post', url(half.person), { waived: true })
    assert.isTrue(await isReady(half.person))
    const late = await send(client, half.user, 'post', `${half.mine}/steps/${toSign.id}/sign`, {
      agree: true,
      name: 'Me',
      hash: 'a'.repeat(64),
    })
    late.assertFlashMessage('error', 'The company does not need this from you.')

    const { mails } = mail.fake()
    await send(client, owner, 'post', url(half.person), { waived: false })
    assert.equal(await stateOf(half.person, 1), 'todo')
    mails.assertQueuedCount(StartNewsNotification, 1)
    const done = await send(client, owner, 'post', url(ready.person), { waived: true })
    done.assertFlashMessage('error', 'This is done already.')
  })
})

test.group('Before the start: signing', (group) => {
  setup(group)

  test('not without the tick, a name and a confirmed address', async ({ client, assert }) => {
    const start = await createStart()
    const step = await createStep(start.project, 'sign')
    const [one] = start.people
    await sign(client, one, step, { agree: false })
    await sign(client, one, step, { name: ' ' })
    await one.user.merge({ emailVerifiedAt: null }).save()
    const response = await sign(client, one, step)
    response.assertFlashMessage('error', 'Please confirm your email address first.')
    assert.lengthOf(await ProjectAgreement.all(), 0)
  })

  test('a text with HTML in it is shown and kept without', async ({ client, assert }) => {
    const start = await createStart()
    const body = 'Hello <script>alert(1)</script> [x](javascript:alert(1)) there'
    const step = await createStep(start.project, 'sign', { body })
    await sign(client, start.people[0], step)
    const { record } = await ProjectAgreement.firstOrFail()
    assert.notInclude(record, '<script')
    assert.notInclude(record, 'href=\\"javascript')
  })
})

test.group('Before the start: tests', (group) => {
  setup(group)

  test('a test that was not passed looks to the company like one not taken', async ({
    client,
    assert,
  }) => {
    const { owner, base, project, people } = await createStart(4)
    const bank = await createSkillTest()
    await createStep(project, 'test', { skillTestId: bank.id })
    const [none, failed, hidden, shown] = people
    await createAttempt(failed.user, bank, 'failed')
    await createAttempt(hidden.user, bank, 'passed')
    await createAttempt(shown.user, bank, 'passed', true)

    const table = await see(client, owner, base)
    const byId = new Map<number, any>(table.people.map((row: any) => [row.id, row]))
    const row = ({ person }: Setup['people'][number]) => {
      const { states, ready, work } = byId.get(person.id)
      return { states, ready, work: work.type }
    }
    assert.deepEqual(row(failed), row(none))
    assert.deepEqual(row(hidden), row(none))
    assert.deepEqual(row(shown).states, ['done'])
    const pages = await Promise.all(
      [none, failed, hidden].map(async ({ person }) => {
        const page = await see(client, owner, `${base}/people/${person.id}`)
        return JSON.stringify({ steps: page.steps, ready: page.person.ready })
      })
    )
    assert.equal(pages[1], pages[0])
    assert.equal(pages[2], pages[0])

    // They themselves read what is so.
    const own = async ({ user, mine }: Setup['people'][number]) => {
      const { start } = await see(client, user, mine)
      return start.list.steps[0].myTest
    }
    const [nothing, tried, kept] = await Promise.all([none, failed, hidden].map(own))
    assert.isNull(nothing.startFrom)
    assert.isNotNull(tried.startFrom)
    assert.isTrue(kept.passed)
  })
})

test.group('Before the start: documents', (group) => {
  setup(group)

  test('a refused document is gone, and the next one can come', async ({ client, assert }) => {
    const start = await createStart()
    const { owner, base, project, people } = start
    const [one] = people
    const step = await createStep(project, 'document')
    await handIn(client, one, step)
    const first = await documentOf(one.person)
    assert.isTrue(await documentExists(first.fileKey!))
    const check = (id: number, body: object) =>
      send(client, owner, 'post', `${base}/documents/${id}/check`, body)

    await check(first.id, { accepted: false })
    await first.refresh()
    assert.equal(first.status, 'waiting')
    const { mails } = mail.fake()
    await check(first.id, { accepted: false, reason: 'It ran out in May.' })
    await first.refresh()
    assert.deepInclude(first.$attributes, { status: 'refused', reason: 'It ran out in May.' })

    assert.isNull(first.fileKey)
    mails.assertQueued(StartNewsNotification, ({ message }) => {
      return (
        message.hasTo(one.user.email) &&
        message.nodeMailerMessage.subject === 'Please hand in another document: Harbour'
      )
    })
    const page = await see(client, one.user, `${one.mine}/steps/${step.id}`)
    assert.equal(page.document.reason, 'It ran out in May.')
    const gone = await client.get(`${base}/documents/${first.id}`).loginAs(owner)
    gone.assertStatus(404)

    await handIn(client, one, step)
    const second = await documentOf(one.person)
    assert.notEqual(second.id, first.id)
    // A colleague who still has the first one open decides nothing about the second.
    const late = await check(first.id, { accepted: true })
    assert.include(late.flashMessage('error'), 'not here any more')
    await check(second.id, { accepted: true })
    assert.deepEqual(await statesOf(one.person), ['done'])
    const again = await handIn(client, one, step)
    again.assertFlashMessage('error', 'The company has accepted your document already.')
  })

  test('only a PDF or a picture, by what is in it, and not too large', async ({
    client,
    assert,
  }) => {
    const { project, people } = await createStart()
    const step = await createStep(project, 'document')
    const before = await files()
    const fake = await handIn(client, people[0], step, notPdf)
    assert.include(JSON.stringify(fake.flashMessages()), 'Choose a PDF, JPEG or PNG file.')
    // Should the sniffing of the framework ever let one through.
    await assert.rejects(
      () => storeDocument({ tmpPath: notPdf } as MultipartFile),
      'This is not a PDF, JPEG or PNG file, whatever its name says.'
    )
    await handIn(client, people[0], step, app.makePath('tests/fixtures', 'notes.txt'), 'notes.txt')
    const large = await client
      .post(`${people[0].mine}/steps/${step.id}/document`)
      .file('document', Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(10_600_000)]), {
        filename: 'large.pdf',
      })
      .withCsrfToken()
      .loginAs(people[0].user)
      .redirects(0)
    assert.include(JSON.stringify(large.flashMessages()), 'larger than 10 MB')
    assert.lengthOf(await ProjectDocument.all(), 0)
    assert.deepEqual(await files(), before)
  })

  test('replaced and taken back: no file stays behind', async ({ client, assert }) => {
    const { project, people } = await createStart()
    const [one] = people
    const step = await createStep(project, 'document')
    const { mails } = mail.fake()
    const before = await files()
    await handIn(client, one, step)
    await handIn(client, one, step)
    assert.lengthOf(await files(), before.length + 1)
    assert.lengthOf(await ProjectDocument.all(), 1)
    // The team knows that there is something to look at.
    mails.assertQueuedCount(StartDocumentsNotification, 1)
    await send(client, one.user, 'delete', `${one.mine}/steps/${step.id}/document`)
    assert.deepEqual(await files(), before)
    assert.deepEqual(await statesOf(one.person), ['todo'])
  })

  test('an accepted file goes after thirty days and stays accepted', async ({ client, assert }) => {
    const { project, people, owner, base } = await createStart()
    const [one] = people
    const step = await createStep(project, 'document')
    await handIn(client, one, step)
    const document = await documentOf(one.person)
    await send(client, owner, 'post', `${base}/documents/${document.id}/check`, { accepted: true })
    await tidyStart(DateTime.now().plus({ days: 29 }))
    assert.isTrue(await documentExists(document.fileKey!))
    await tidyStart(DateTime.now().plus({ days: 31 }))
    assert.isFalse(await documentExists(document.fileKey!))
    assert.deepEqual(await statesOf(one.person), ['done'])
    const page = await see(client, one.user, `${one.mine}/steps/${step.id}`)
    assert.isFalse(page.document.file)
  })

  test('a file that nothing points to is swept up', async ({ client, assert }) => {
    const { project, people } = await createStart()
    const step = await createStep(project, 'document')
    await handIn(client, people[0], step)
    const document = await documentOf(people[0].person)
    const old = new Date(Date.now() - 3 * 86_400_000)
    await utimes(join(storageRoot(), document.fileKey!), old, old)
    await tidyStart()
    assert.isTrue(await documentExists(document.fileKey!))
    await db.from('project_documents').where('id', document.id).delete()
    await tidyStart()
    assert.isFalse(await documentExists(document.fileKey!))
  })
})

async function files() {
  const names = await readdir(join(storageRoot(), 'project-documents')).catch(() => [])
  return names.toSorted()
}

test.group('Before the start: the end of a place', (group) => {
  setup(group)

  /** Somebody who has read, signed and handed in. */
  async function through(client: ApiClient) {
    const start = await createStart()
    const [one] = start.people
    const read = await createStep(start.project, 'read')
    const toSign = await createStep(start.project, 'sign')
    const document = await createStep(start.project, 'document')
    await send(client, one.user, 'post', `${one.mine}/steps/${read.id}/read`, { revision: 1 })
    await sign(client, one, toSign)
    await handIn(client, one, document)
    const { fileKey } = await documentOf(one.person)
    return { ...start, one, read, toSign, document, fileKey: fileKey! }
  }

  test('somebody who leaves: what they signed stays, the rest goes', async ({ client, assert }) => {
    const { one, owner, base, fileKey } = await through(client)
    await send(client, one.user, 'post', `${one.mine}/leave`, { reason: 'Another offer' })
    await one.person.refresh()
    assert.equal(one.person.status, 'left')
    assert.isFalse(await documentExists(fileKey))
    assert.lengthOf(await ProjectDocument.all(), 0)
    assert.lengthOf(await ProjectStepMark.all(), 0)
    const agreement = await ProjectAgreement.firstOrFail()
    assert.equal(agreement.personId, one.person.id)

    const { start } = await see(client, one.user, one.mine)
    assert.isNull(start.list)
    assert.lengthOf(start.signed, 1)
    await see(client, one.user, `${one.mine}/agreements/${agreement.id}`)
    const { agreements } = await see(client, owner, `${base}/agreements`)
    assert.equal(agreements[0].where, 'gone')
    const page = await client.get(`${base}/people/${one.person.id}`).loginAs(owner)
    page.assertStatus(404)
    const table = await see(client, owner, base)
    assert.lengthOf(table.people, 0)

    // Back with a new offer: signed counts, the document is asked for again.
    await one.person.merge({ status: 'placed' }).save()
    assert.deepEqual(await statesOf(one.person), ['todo', 'done', 'todo'])
  })

  test('taken out by the company: the same', async ({ client, assert }) => {
    const { one, owner, project, fileKey, toSign } = await through(client)
    await send(client, owner, 'post', `/employer/projects/${project.id}/take-out`, {
      people: [one.person.id],
      reason: 'No longer needed',
    })
    await one.person.refresh()
    assert.equal(one.person.status, 'removed')
    assert.isFalse(await documentExists(fileKey))
    assert.lengthOf(await ProjectAgreement.all(), 1)
    const late = await send(client, one.user, 'post', `${one.mine}/steps/${toSign.id}/sign`, {
      agree: true,
      name: 'Me',
      hash: 'a'.repeat(64),
    })
    late.assertFlashMessage('error', 'You do not have a place in this project any more.')
  })

  test('a deleted account leaves what was signed, for ten years', async ({ client, assert }) => {
    const { one, owner, project, base, fileKey } = await through(client)
    await deleteAccount(one.user)
    assert.isFalse(await documentExists(fileKey))
    assert.lengthOf(await ProjectDocument.all(), 0)
    assert.lengthOf(await ProjectStepMark.all(), 0)
    const agreement = await ProjectAgreement.firstOrFail()
    assert.isNull(agreement.personId)
    assert.isNotNull(agreement.accountDeletedAt)
    const { agreements } = await see(client, owner, `${base}/agreements`)
    assert.deepInclude(agreements[0], { person: 'Applicant 1', where: 'deleted' })

    // The text is about this project, so it stays as long.
    const response = await send(client, owner, 'delete', `/employer/projects/${project.id}`)
    assert.include(JSON.stringify(response.flashMessages()), 'signed')
    assert.isNotNull(await Project.find(project.id))
    await tidyStart(DateTime.now().plus({ years: 9 }))
    assert.lengthOf(await ProjectAgreement.all(), 1)
    await tidyStart(DateTime.now().plus({ years: 10, days: 2 }))
    assert.lengthOf(await ProjectAgreement.all(), 0)
  })

  test('a closed project goes on for those who have a place', async ({ client, assert }) => {
    const { one, owner, project, base, document, fileKey } = await through(client)
    await closeProject(project, owner)
    assert.isTrue(await documentExists(fileKey))
    const { id } = await documentOf(one.person)
    await send(client, owner, 'post', `${base}/documents/${id}/check`, {
      accepted: false,
      reason: 'Too dark.',
    })
    await handIn(client, one, document)
    assert.deepEqual(await statesOf(one.person), ['done', 'done', 'check'])
  })

  test('a project that is over: no documents, and nothing more to do', async ({
    client,
    assert,
  }) => {
    const { one, owner, project, base, document, toSign, fileKey } = await through(client)
    await project.merge({ startsOn: addDays(today, -40), endsOn: addDays(today, -3) }).save()
    await tidyStart()
    assert.isFalse(await documentExists(fileKey))
    assert.lengthOf(await ProjectAgreement.all(), 1)
    const over = await handIn(client, one, document)
    over.assertFlashMessage('error', 'The project is over, so there is nothing left to do here.')
    const added = await send(client, owner, 'post', `${base}/steps`, {
      kind: 'read',
      title: 'Late',
      body: BODY,
    })
    added.assertFlashMessage('error', 'The project is over.')
    await send(client, owner, 'delete', `${base}/steps/${toSign.id}`)
    await toSign.refresh()
    const page = await see(client, one.user, `${one.mine}/steps/${toSign.id}`)
    assert.isNotNull(page.onHold)
  })

  test('nobody left in the company: the documents go', async ({ client, assert }) => {
    const { owner, fileKey } = await through(client)
    await deleteAccount(owner)
    await tidyStart()
    assert.isFalse(await documentExists(fileKey))
    assert.lengthOf(await ProjectAgreement.all(), 1)
  })
})

test.group('Before the start: who may', (group) => {
  setup(group)

  test('another company and another candidate find nothing', async ({ client, assert }) => {
    const { owner, project, people, base } = await createStart()
    const [one] = people
    const other = await createStart()
    const step = await createStep(project, 'document')
    const toSign = await createStep(project, 'sign')
    await handIn(client, one, step)
    await sign(client, one, toSign)
    const document = await documentOf(one.person)
    const agreement = await ProjectAgreement.firstOrFail()

    const stranger = other.people[0]
    for (const url of [
      one.mine,
      `${one.mine}/steps/${step.id}`,
      `${one.mine}/documents/${document.id}`,
      `${one.mine}/agreements/${agreement.id}`,
      `${one.mine}/agreements/${agreement.id}/record`,
      // The place is theirs, and what is asked for is not in it.
      `${stranger.mine}/documents/${document.id}`,
      `${stranger.mine}/agreements/${agreement.id}`,
    ]) {
      const response = await client.get(url).loginAs(stranger.user)
      response.assertStatus(404)
    }
    for (const url of [
      base,
      `${base}/agreements`,
      `${base}/people/${one.person.id}`,
      `${base}/documents/${document.id}`,
      `${other.base}/people/${one.person.id}`,
      `${other.base}/documents/${document.id}`,
      `${other.base}/agreements/${agreement.id}`,
      `${other.base}/steps/${step.id}/edit`,
    ]) {
      const response = await client.get(url).loginAs(other.owner)
      response.assertStatus(404)
    }
    await send(client, other.owner, 'post', `${other.base}/documents/${document.id}/check`, {
      accepted: true,
    })
    await send(client, other.owner, 'delete', `${other.base}/steps/${step.id}`)
    await send(
      client,
      other.owner,
      'post',
      `${other.base}/people/${one.person.id}/steps/${step.id}/waive`,
      { waived: true }
    )
    await handIn(client, { ...stranger, mine: one.mine }, step)
    await handIn(client, stranger, step)
    await document.refresh()
    assert.equal(document.status, 'waiting')
    assert.lengthOf(await ProjectDocument.all(), 1)
    await client
      .get(base)
      .loginAs(owner)
      .then((response) => response.assertStatus(200))
  })

  test('a {$self} sees nothing of it, not even a hint')
    .with(['hiring_manager', 'interviewer'] as const)
    .run(async ({ client, assert }, role) => {
      const { company, owner, people, base, job, project } = await createStart()
      const step = await createStep(project, 'document', { title: 'Proof of insurance' })
      await handIn(client, people[0], step)
      const document = await documentOf(people[0].person)
      const member = await addMember(company, role)
      const membership = await CompanyMember.findByOrFail('user_id', member.id)
      await db.table('company_member_adverts').insert({ member_id: membership.id, job_id: job.id })
      for (const url of [base, `${base}/documents/${document.id}`, `${base}/agreements`]) {
        const response = await client.get(url).loginAs(member)
        response.assertStatus(403)
      }
      const check = await send(client, member, 'post', `${base}/documents/${document.id}/check`, {
        accepted: true,
      })
      check.assertStatus(403)
      const form = `/employer/work/new?application=${people[0].person.applicationId}`
      const response = await client.get(form).withInertia().loginAs(member)
      assert.notInclude(response.text(), 'Proof of insurance')
      const mine = await see(client, owner, form)
      assert.deepEqual(mine.openBefore, [
        {
          projectId: project.id,
          personId: people[0].person.id,
          title: 'Harbour',
          open: ['Proof of insurance'],
        },
      ])
    })

  test('a suspended company asks for nothing, and nobody hands in', async ({ client, assert }) => {
    const { company, owner, project, people, base } = await createStart()
    const step = await createStep(project, 'document')
    await company.merge({ suspendedAt: DateTime.now() }).save()
    const response = await handIn(client, people[0], step)
    assert.include(response.flashMessage('error'), 'is suspended on this site')
    await send(client, owner, 'post', `${base}/steps`, { kind: 'read', title: 'New', body: BODY })
    assert.lengthOf(await ProjectStep.query().where('project_id', project.id), 1)
    assert.lengthOf(await ProjectDocument.all(), 0)
  })

  test('a step of another kind or of the company is not theirs to do', async ({
    client,
    assert,
  }) => {
    const { owner, project, people, base } = await createStart()
    const [one] = people
    const ours = await createStep(project, 'todo', { tickedBy: 'company' })
    const theirs = await createStep(project, 'todo')
    await send(client, one.user, 'post', `${one.mine}/steps/${ours.id}/tick`, { done: true })
    await send(client, one.user, 'post', `${one.mine}/steps/${ours.id}/read`, { revision: 1 })
    await handIn(client, one, ours)
    await send(client, owner, 'post', `${base}/people/${one.person.id}/steps/${theirs.id}/tick`, {
      done: true,
    })
    assert.deepEqual(await statesOf(one.person), ['company', 'todo'])
    assert.lengthOf(await ProjectDocument.all(), 0)
  })
})

test.group('Before the start: reminders', (group) => {
  setup(group)

  /** Wednesday, noon in UTC, far enough from now. */
  const noon = DateTime.utc().plus({ weeks: 2 }).startOf('week').plus({ days: 2, hours: 12 })
  const at = (when: DateTime) => remindLateStarters(when.toJSDate())

  async function late(count = 1) {
    const start = await createStart(count, { startsOn: addDays(today, 60) })
    const step = await createStep(start.project, 'read')
    return { ...start, step }
  }

  test('once a week over all projects, and not to somebody who is through', async ({
    client,
    assert,
  }) => {
    const { step, people, project } = await late(2)
    const [slow, done] = people
    await send(client, done.user, 'post', `${done.mine}/steps/${step.id}/read`, { revision: 1 })
    const other = await createStart()
    await createStep(other.project, 'sign')
    await other.people[0].person.merge({ candidateId: slow.user.id, applicationId: null }).save()

    const { mails } = mail.fake()
    // Nobody is late on the day after.
    assert.equal(await remindLateStarters(DateTime.now().plus({ days: 1 }).toJSDate()), 0)
    assert.equal(await at(noon), 1)
    mails.assertQueued(StartReminderNotification, ({ message }) => {
      message.assertHtmlIncludes('Harbour')
      message.assertTextIncludes(`/project-places/${slow.person.id}`)
      message.assertTextIncludes(`/project-places/${other.people[0].person.id}`)
      return message.hasTo(slow.user.email)
    })
    assert.equal(await at(noon.plus({ hours: 1 })), 0)
    assert.equal(await at(noon.plus({ days: 6 })), 0)
    assert.equal(await at(noon.plus({ days: 7 })), 1)
    assert.equal(await at(noon.plus({ days: 14 })), 1)
    assert.equal(await at(noon.plus({ days: 21 })), 1)
    // Four without an answer: a fifth would not help either.
    assert.equal(await at(noon.plus({ days: 28 })), 0)
    await project.refresh()
    await other.project.refresh()
    // Doing one thing makes them heard again.
    await send(client, slow.user, 'post', `${slow.mine}/steps/${step.id}/read`, { revision: 1 })
    assert.equal(await at(noon.plus({ days: 28 })), 1)
  }).timeout(20_000)

  test('by the clock of the person, and not on a weekend', async ({ assert }) => {
    const { people } = await late()
    await CandidatePreference.updateOrCreate(
      { userId: people[0].user.id },
      { timeZone: 'Asia/Tokyo' }
    )
    // Nine in the evening there.
    assert.equal(await at(noon), 0)
    assert.equal(await at(noon.plus({ days: 3, hours: -10 })), 0)
    assert.equal(await at(noon.plus({ days: 1, hours: -10 })), 1)
  })

  test('none to somebody who waits for the company or cannot do anything', async ({
    client,
    assert,
  }) => {
    const { project, people, step, company } = await late(3)
    const [handedIn, waits, blocked] = people
    await step.delete()
    const document = await createStep(project, 'document')
    const bank = await createSkillTest()
    const theirs = await createStep(project, 'test', { skillTestId: bank.id })
    await createStep(project, 'todo', { tickedBy: 'company' })
    for (const one of people) await handIn(client, one, document)
    await createAttempt(handedIn.user, bank, 'passed', true)
    await createAttempt(waits.user, bank, 'passed', true)
    // Failed yesterday as seen from then, so there is nothing to do but wait.
    await createAttempt(blocked.user, bank, 'failed', false, 1)
    assert.equal(await remindLateStarters(noon.toJSDate()), 0)
    assert.equal(await stateOf(blocked.person, 1), 'todo')
    await SkillTestAttempt.query().where('user_id', blocked.user.id).delete()
    await company.merge({ suspendedAt: DateTime.now() }).save()
    assert.equal(await at(noon), 0)
    await company.merge({ suspendedAt: null }).save()
    assert.equal(await at(noon), 1)
    assert.isDefined(theirs)
  })

  test('sooner when the first day is near, and counted from the place', async ({ assert }) => {
    const start = await createStart(1, { startsOn: noon.plus({ days: 3 }).toISODate()! })
    await createStep(start.project, 'read')
    await ProjectEvent.create({
      projectId: start.project.id,
      personId: start.people[0].person.id,
      kind: 'placed',
    })
    await db
      .from('project_events')
      .where('person_id', start.people[0].person.id)
      .update({ created_at: noon.minus({ days: 1 }).toJSDate() })
    assert.equal(await at(noon), 0)
    assert.equal(await at(noon.plus({ days: 1 })), 1)
  })

  test('an email that has nothing to say any more is not sent', async ({ client, assert }) => {
    const { people, step } = await late()
    const [one] = people
    const again = () => StartReminderNotification.fromQueue({ userId: one.user.id })
    const news = { personId: one.person.id, stepId: null }
    assert.isNotNull(await again())
    assert.isNotNull(await StartNewsNotification.fromQueue(news))
    await send(client, one.user, 'post', `${one.mine}/steps/${step.id}/read`, { revision: 1 })
    assert.isNull(await again())
    assert.isNull(await StartNewsNotification.fromQueue(news))
    assert.isNull(await StartDocumentsNotification.fromQueue({ projectId: one.person.projectId }))
  })
})

/** These commit, because requests at once need connections of their own. */
test.group('Before the start: at the same time', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.setup(async () => {
    await limiter.clear()
    mail.fake()
    return async () => {
      mail.restore()
      await removeCommitted(companies, users)
    }
  })

  test('two clicks sign once, and two uploads leave one file', async ({ client, assert }) => {
    const start = await createStart()
    const [one] = start.people
    companies.push(start.company)
    users.push(start.owner, one.user)
    const toSign = await createStep(start.project, 'sign')
    const document = await createStep(start.project, 'document')
    const { agreement } = await see(client, one.user, `${one.mine}/steps/${toSign.id}`)
    const signature = { agree: true, name: 'Me', hash: agreement.hash }
    const url = `${one.mine}/steps/${toSign.id}/sign`
    const before = await files()
    const responses = await Promise.all([
      ...[1, 2, 3].map(() => send(client, one.user, 'post', url, signature)),
      ...[1, 2, 3].map(() => handIn(client, one, document)),
    ])
    for (const response of responses) response.assertStatus(302)
    const mine = { person_id: one.person.id }
    assert.lengthOf(await ProjectAgreement.query().where(mine), 1)
    const rows = await ProjectDocument.query().where(mine)
    assert.lengthOf(rows, 1)
    const now = await files()
    const left = now.filter((name) => !before.includes(name))
    assert.deepEqual(left, [rows[0].fileKey!.split('/')[1]])
    await removeStep(start.project, document.id)
  })

  test('a step is taken off while somebody signs it', async ({ client, assert }) => {
    const start = await createStart()
    const [one] = start.people
    companies.push(start.company)
    users.push(start.owner, one.user)
    const toSign = await createStep(start.project, 'sign')
    const [response] = await Promise.all([
      sign(client, one, toSign),
      send(client, start.owner, 'delete', `${start.base}/steps/${toSign.id}`),
    ])
    response.assertStatus(302)
    const rows = await ProjectAgreement.query().where('person_id', one.person.id)
    assert.isTrue(rows.every((row) => row.stepId === null))
    assert.lengthOf(await ProjectStep.query().where('project_id', start.project.id), 0)
  })
})
