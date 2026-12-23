import { access } from 'node:fs/promises'
import { test } from '@japa/runner'
import type { ApiClient, ApiResponse } from '@japa/api-client'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type Application from '#models/application'
import AuditLog from '#models/audit_log'
import CaseAttempt from '#models/case_attempt'
import CaseDocument from '#models/case_document'
import CaseLevel from '#models/case_level'
import CaseSuggestion from '#models/case_suggestion'
import type Company from '#models/company'
import type { MemberRole } from '#models/company_member'
import Job from '#models/job'
import User from '#models/user'
import WrittenCase from '#models/written_case'
import CaseInvitationNotification from '#mails/case_invitation_notification'
import CaseUpdateNotification from '#mails/case_update_notification'
import CaseWayNotification from '#mails/case_way_notification'
import { CASE_ANSWER_MAX, CASE_TERMS } from '#domain/written_case'
import { deleteAccount } from '#services/account_deletion'
import { addDocument, caseFileUrl, copyCase, sweepCaseFiles } from '#services/case_files'
import { queueSuggestions } from '#services/case_reading'
import { handIn, invite, saveText, tendCases } from '#services/case_service'
import { readPdfText } from '#services/cv_text'
import { LlmFailed } from '#services/llm/index'
import { mediaPath, mediaSize, readMedia, storeMedia } from '#services/media_storage'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
  fakeLlm,
  removeCommitted,
} from '#tests/helpers'

const fixture = (name: string) => app.makePath('tests/fixtures', name)
const store = (name = 'cvs/one_column.pdf') => storeMedia('cases', 'pdf', fixture(name))

const POINTS = [
  { title: 'POINT-ONE looks for the cause', lookFor: 'LOOK-FOR why it broke twice' },
  { title: 'POINT-TWO writes kindly', lookFor: null },
]
const ANSWER = `I would ask the driver first how the parcel was loaded, because it broke twice.

Dear customer, I am sorry. The new one leaves today and I call you on Friday. Yours, Ana Pop.`

async function createCase(job: Job, overrides: Partial<WrittenCase> = {}) {
  const row = await WrittenCase.create({
    jobId: job.id,
    enabled: true,
    title: 'A broken parcel',
    text: 'TASK-TEXT: answer the **customer**. <script>alert(1)</script>',
    minutes: 60,
    points: POINTS,
    suggestsScores: true,
    ...overrides,
  })
  await CaseDocument.create({ caseId: row.id, title: 'Letter', kind: 'text', body: 'LETTER-TEXT' })
  const fileKey = await store('cv.pdf')
  await CaseDocument.create({
    caseId: row.id,
    title: 'Prices',
    kind: 'pdf',
    fileKey,
    fileName: 'prices.pdf',
    fileSize: 10,
  })
  return row
}

async function invited(
  overrides: Partial<CaseAttempt> = {},
  caseOverrides: Partial<WrittenCase> = {}
) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const writtenCase = await createCase(job, caseOverrides)
  const documents = await CaseDocument.query().where('case_id', writtenCase.id).orderBy('id')
  const candidate = await createUser({ fullName: 'Ana Pop' })
  const application = await createApplication(job, candidate)
  const attempt = await CaseAttempt.create({
    applicationId: application.id,
    invitedById: owner.id,
    status: 'invited',
    expiresAt: DateTime.now().plus({ days: 14 }),
    ...overrides,
  })
  const page = `/cases/${attempt.id}`
  const teamPage = `/employer/applications/${application.id}/case`
  return {
    company,
    owner,
    job,
    writtenCase,
    documents,
    candidate,
    application,
    attempt,
    page,
    teamPage,
  }
}

/** The same, started ten minutes ago, by somebody who was told that a model may read it. */
async function working(
  overrides: Partial<CaseAttempt> = {},
  caseOverrides: Partial<WrittenCase> = {}
) {
  const set = await invited({}, caseOverrides)
  const at = DateTime.now().minus({ minutes: 10 })
  const { title, text, minutes, points } = set.writtenCase
  set.attempt.merge({
    status: 'active',
    task: {
      title,
      text,
      minutes,
      points,
      documents: set.documents.map((row) => ({ id: row.id, title: row.title, kind: row.kind })),
    },
    toldOfModel: true,
    consentedAt: at,
    startedAt: at,
    clockStartedAt: at,
    expiresAt: at.plus({ hours: 25 }),
    ...overrides,
  })
  await set.attempt.save()
  return set
}

const finished = (overrides: Partial<CaseAttempt> = {}) =>
  working({
    status: 'finished',
    endReason: 'handed_in',
    clockStartedAt: null,
    finishedAt: DateTime.now().minus({ minutes: 1 }),
    answer: ANSWER,
    ...overrides,
  })

function browser(client: ApiClient, user: User) {
  const send =
    (method: 'post' | 'put' | 'delete') =>
    (url: string, body: object = {}) =>
      client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)
  return {
    async props<Props = any>(url: string) {
      const response = await client.get(url).withInertia().loginAs(user)
      return response.inertiaProps as Props
    },
    /** What a candidate sees of their case, or a part of it. */
    async attempt(url: string, part: (attempt: any) => any = (it) => it) {
      const { attempt } = await this.props(url)
      return part(attempt)
    },
    /** What the team sees of an answer. */
    async report(url: string, part: (report: any) => any = (it) => it) {
      const { answer } = await this.props(url)
      return part(answer.report)
    },
    /** The case on a page of the team. */
    async set(url: string) {
      const { writtenCase } = await this.props(url)
      return writtenCase
    },
    async text(url: string) {
      const response = await client.get(url).loginAs(user)
      return response.text()
    },
    async saves(url: string, body: { text: string }): Promise<boolean> {
      const response = await send('post')(`${url}/save`, body)
      return response.body().saved
    },
    get: (url: string) => client.get(url).loginAs(user).redirects(0),
    upload: (url: string, name: string, filename = 'My answer.pdf') =>
      client
        .post(url)
        .file('file', fixture(name), { filename, contentType: 'application/pdf' })
        .withCsrfToken()
        .loginAs(user)
        .redirects(0),
    post: send('post'),
    put: send('put'),
    delete: send('delete'),
  }
}

/** What the page says next to a field after a form came back. */
const errorOf = (response: ApiResponse, field: string) =>
  String(
    response.flashMessage('errorsBag')?.[field] ?? response.flashMessage('inputErrorsBag')?.[field]
  )

const startWith = (more: object = {}) => ({
  consent: true,
  terms: CASE_TERMS,
  modelReads: true,
  ...more,
})

const good = (quote: string, score: number | null = 4) => ({
  quotes: [quote],
  reason: 'The candidate shows it. One thing is missing.',
  score,
})
const FIRST = good('I would ask the driver first how the parcel was loaded')
const SECOND = good('Dear customer, I am sorry.', 3)

async function answers(request: PromiseLike<ApiResponse>, status: number) {
  const response = await request
  response.assertStatus(status)
}

async function suggestAll() {
  await queueSuggestions()
  const jobs = await drainJobs()
  return jobs
    .filter(({ kind }) => String(kind).startsWith('case_suggestions'))
    .map(({ result }) => result)
}

const exists = (key: string) =>
  access(mediaPath(key)).then(
    () => true,
    () => false
  )

test.group('Cases: setting one up', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const form = {
    enabled: true,
    title: 'A broken parcel',
    text: 'A customer writes for the second time. Answer them.',
    minutes: 60,
    points: [{ title: 'Looks for the cause', lookFor: '' }],
    suggestsScores: false,
  }

  test('an owner sets it up, and longer than two hours is refused with the reason', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const team = browser(client, owner)
    const page = `/employer/jobs/${job.id}/case`

    for (const minutes of [121, 14, 600]) {
      const refused = await team.put(page, { ...form, minutes })
      assert.match(errorOf(refused, 'minutes'), /15 to 120 minutes.*work is paid/)
    }
    assert.isNull(await WrittenCase.findBy('jobId', job.id))

    const saved = await team.put(page, form)
    saved.assertStatus(302)
    const row = await WrittenCase.findByOrFail('jobId', job.id)
    assert.deepEqual(row.points, [{ title: 'Looks for the cause', lookFor: null }])
    assert.isFalse(row.suggestsScores)
    assert.exists(await AuditLog.query().where('action', 'case.update').first())
  })

  test('documents are PDFs by their first bytes or pasted text, five at most', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const team = browser(client, owner)
    const page = `/employer/jobs/${job.id}/case`
    const add = (name: string, filename: string) =>
      team.upload(`${page}/documents`, name, filename).field('title', 'Prices')

    await add('cv.pdf', 'prices.pdf')
    assert.lengthOf(await CaseDocument.all(), 0)

    await team.put(page, form)
    assert.match(errorOf(await add('fake.pdf', 'prices.pdf'), 'file'), /not a PDF/)
    assert.match(errorOf(await add('notes.txt', 'notes.txt'), 'file'), /not a PDF/)
    assert.lengthOf(await CaseDocument.all(), 0)

    await add('cv.pdf', 'prices.pdf')
    const text = { kind: 'text', title: 'Letter', body: '<b>as it is</b>' }
    for (let i = 0; i < 5; i++) await team.post(`${page}/documents`, text)
    const { documents } = await team.set(page)
    assert.lengthOf(documents, 5)
    assert.equal(documents[0].file.name, 'prices.pdf')
    assert.equal(documents[1].body, '<b>as it is</b>')

    const { fileKey } = await CaseDocument.findOrFail(documents[0].id)
    await team.delete(`${page}/documents/${documents[0].id}`)
    assert.isNull(await CaseDocument.find(documents[0].id))
    assert.isFalse(await exists(fileKey!))
  })

  test('a trial shows the case and stores nothing', async ({ client, assert }) => {
    const { owner, job, attempt } = await invited()
    const team = browser(client, owner)
    const page = `/employer/jobs/${job.id}/case/trial`
    const { task, canSuggest } = await team.props(page)
    assert.isFalse(canSuggest)
    assert.include(task.html, 'TASK-TEXT')
    assert.notInclude(task.html, '<script')

    const llm = fakeLlm().answer('scoring', FIRST)
    const response = await team.post(page, { text: ANSWER, point: 0 })
    response.assertStatus(200)
    assert.equal(response.body().suggestion.score, 4)
    assert.lengthOf(llm.calls, 1)
    assert.lengthOf(await CaseAttempt.all(), 1)
    assert.propertyVal(await attempt.refresh(), 'status', 'invited')
    assert.lengthOf(await CaseSuggestion.all(), 0)
  })

  test('a copy of an advert has files of its own', async ({ assert }) => {
    const { company, job, documents } = await invited()
    const other = await createJob(company)
    await db.transaction((trx) => copyCase(job.id, other.id, trx))
    const copy = await WrittenCase.findByOrFail('jobId', other.id)
    const copied = await CaseDocument.query().where('case_id', copy.id).orderBy('id')
    assert.deepEqual(
      copied.map((row) => row.title),
      ['Letter', 'Prices']
    )
    assert.notEqual(copied[1].fileKey, documents[1].fileKey)
    assert.isTrue(await exists(copied[1].fileKey!))
  })

  test('deleting a draft deletes its files', async ({ client, assert }) => {
    const { owner, job, documents, attempt } = await invited()
    const fileKey = await store()
    await attempt.merge({ fileKey, fileName: 'a.pdf', fileSize: 1 }).save()
    await job.merge({ status: 'draft' }).save()
    await browser(client, owner).delete(`/employer/jobs/${job.id}`)
    assert.isNull(await Job.find(job.id))
    assert.isFalse(await exists(documents[1].fileKey!))
    assert.isFalse(await exists(fileKey))
  })
})

test.group('Cases: working on one', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('sending it moves nothing, and it is sent once', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const application = await createApplication(job)
    const team = browser(client, owner)
    const page = `/employer/applications/${application.id}/case`

    await team.post(page)
    assert.lengthOf(await CaseAttempt.all(), 0)
    await createCase(job)
    await team.post(page)
    await team.post(page)
    assert.lengthOf(await CaseAttempt.all(), 1)
    mails.assertQueuedCount(CaseInvitationNotification, 1)
    assert.propertyVal(await application.refresh(), 'status', 'new')
  })

  test('before the start the page says what comes, and shows neither task nor list', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const { candidate, page } = await invited()
    const me = browser(client, candidate)
    const { attempt } = await me.props(page)
    assert.include(attempt, {
      title: 'A broken parcel',
      minutes: 60,
      documentCount: 2,
      modelReads: true,
      task: null,
      written: null,
      block: null,
    })
    const text = await me.text(page)
    for (const hidden of ['TASK-TEXT', 'LETTER-TEXT', 'POINT-ONE', 'LOOK-FOR', 'prices.pdf']) {
      assert.notInclude(text, hidden)
    }
  })

  test('starts only with the consent to what is on the page', async ({ client, assert }) => {
    const { candidate, attempt, page } = await invited()
    const me = browser(client, candidate)
    await me.post(`${page}/start`, startWith({ consent: false }))
    await me.post(`${page}/start`, startWith({ terms: CASE_TERMS + 1 }))
    assert.propertyVal(await attempt.refresh(), 'status', 'invited')

    await me.post(`${page}/start`, startWith())
    await attempt.refresh()
    assert.equal(attempt.status, 'active')
    assert.isTrue(attempt.toldOfModel)
    const shown = await me.attempt(page)
    assert.include(shown.task.html, 'TASK-TEXT')
    assert.notInclude(shown.task.html, '<script')
    assert.lengthOf(shown.task.documents, 2)
    assert.approximately(shown.secondsLeft, 3600, 10)
    assert.notInclude(JSON.stringify(shown), 'POINT-ONE')
  })

  test('nobody else gets to it', async ({ client }) => {
    const { page, owner } = await invited()
    const stranger = browser(client, await createUser())
    for (const [url, response] of [
      [page, await stranger.get(page)],
      ['start', await stranger.post(`${page}/start`, startWith())],
      ['save', await stranger.post(`${page}/save`, { text: 'x' })],
      ['hand-in', await stranger.post(`${page}/hand-in`)],
      ['decline', await stranger.post(`${page}/decline`)],
    ] as const) {
      response.assertStatus(404)
      void url
    }
    const employer = await browser(client, owner).get(page)
    employer.assertStatus(403)
  })

  test('the clock is the one of the server, and more time and breaks count', async ({
    client,
    assert,
  }) => {
    const { candidate, attempt, page } = await invited()
    const me = browser(client, candidate)
    await me.post(`${page}/start`, startWith({ moreTime: 'half' }))
    await attempt.refresh()
    assert.equal(attempt.minutesAllowed, 90)

    await me.post(`${page}/break`, { text: 'before the break' })
    await attempt.refresh()
    assert.equal(attempt.answer, 'before the break')
    const paused = await me.attempt(page)
    assert.isTrue(paused.onBreak)
    assert.isNull(paused.task)
    assert.isNull(paused.written)
    // Nobody writes during a break, neither text nor files.
    const refused = await me.post(`${page}/save`, { text: 'during it' })
    assert.isFalse(refused.body().saved)
    await me.upload(`${page}/file`, 'cv.pdf')
    await attempt.refresh()
    assert.equal(attempt.answer, 'before the break')
    assert.isNull(attempt.fileKey)

    await me.post(`${page}/back`)
    assert.isNotNull(await me.attempt(page, (it) => it.task))
    await me.post(`${page}/hand-in`, { text: 'done' })
    await attempt.refresh()
    assert.include(attempt.toJSON(), { status: 'finished', endReason: 'handed_in', answer: 'done' })
    assert.isNull(attempt.minutesAllowed)
    assert.isNull(attempt.breakUntil)
    assert.equal(attempt.breakSecondsUsed, 0)
    assert.isAtMost(attempt.secondsUsed, 3600)
  })

  test('what was saved is handed in when the time runs out with the page closed', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { candidate, attempt, page } = await working()
    const me = browser(client, candidate)
    const saved = await me.post(`${page}/save`, { text: 'half an answer' })
    assert.isTrue(saved.body().saved)
    assert.equal(await me.attempt(page, (it) => it.written.text), 'half an answer')

    await attempt.refresh()
    await attempt.merge({ clockStartedAt: DateTime.now().minus({ minutes: 62 }) }).save()
    const late = await me.post(`${page}/save`, { text: 'too late' })
    assert.isFalse(late.body().saved)
    await attempt.refresh()
    assert.include(attempt.toJSON(), {
      status: 'finished',
      endReason: 'time',
      answer: 'half an answer',
    })
    mails.assertQueuedCount(CaseUpdateNotification, 1)
  })

  test('the page hands in at the end, and the server still takes it for a moment', async ({
    client,
    assert,
  }) => {
    const { candidate, attempt, page } = await working({
      clockStartedAt: DateTime.now().minus({ minutes: 60, seconds: 5 }),
    })
    await browser(client, candidate).post(`${page}/hand-in`, { text: 'the last word' })
    await attempt.refresh()
    assert.include(attempt.toJSON(), { endReason: 'time', answer: 'the last word' })
  })

  test('the scheduler closes what was left open', async ({ assert }) => {
    const { attempt } = await working({
      clockStartedAt: DateTime.now().minus({ minutes: 70 }),
      answer: 'kept',
    })
    const other = await working({ answer: 'also kept' })
    assert.include(await tendCases(), { closed: 1 })
    await attempt.refresh()
    await other.attempt.refresh()
    assert.include(attempt.toJSON(), { status: 'finished', endReason: 'time', answer: 'kept' })
    assert.equal(other.attempt.status, 'active')
  })

  test('a text that is too long is refused without losing the one before', async ({
    client,
    assert,
  }) => {
    const { candidate, attempt, page } = await working({ answer: 'the one before' })
    const me = browser(client, candidate)
    const text = 'a'.repeat(CASE_ANSWER_MAX + 1)
    await answers(me.post(`${page}/save`, { text }), 422)
    await me.post(`${page}/hand-in`, { text })
    await attempt.refresh()
    assert.include(attempt.toJSON(), { status: 'active', answer: 'the one before' })
    // An empty one is meant.
    await me.post(`${page}/save`, { text: '' })
    assert.propertyVal(await attempt.refresh(), 'answer', '')
    // None at all is not.
    await me.post(`${page}/save`, { text: 'again' })
    await me.post(`${page}/hand-in`)
    assert.propertyVal(await attempt.refresh(), 'answer', 'again')
  })

  test('a file has to be what it says, and a new one replaces it', async ({ client, assert }) => {
    const { candidate, attempt, page } = await working({ answer: 'text' })
    const me = browser(client, candidate)
    assert.match(errorOf(await me.upload(`${page}/file`, 'fake.pdf'), 'file'), /not a PDF/)
    assert.match(
      errorOf(await me.upload(`${page}/file`, 'notes.txt', 'notes.txt'), 'file'),
      /not a PDF/
    )
    assert.propertyVal(await attempt.refresh(), 'fileKey', null)

    await me.upload(`${page}/file`, 'cv.pdf')
    await attempt.refresh()
    const first = attempt.fileKey!
    assert.isTrue(await exists(first))
    await me.upload(`${page}/file`, 'cvs/one_column.pdf', 'Better.pdf')
    await attempt.refresh()
    const second = attempt.fileKey!
    assert.isFalse(await exists(first))
    const { written } = await me.attempt(page)
    assert.equal(written.file.name, 'Better.pdf')
    assert.equal(written.text, 'text')

    await me.delete(`${page}/file`)
    assert.propertyVal(await attempt.refresh(), 'fileKey', null)
    assert.isFalse(await exists(second))
  })

  test('a file that arrives after the end is refused and not kept', async ({ client, assert }) => {
    const { candidate, attempt, page } = await finished()
    const me = browser(client, candidate)
    assert.match(errorOf(await me.upload(`${page}/file`, 'cv.pdf'), 'file'), /time is up/)
    assert.propertyVal(await attempt.refresh(), 'fileKey', null)
  })

  test('whoever has started keeps the case and its documents', async ({ client, assert }) => {
    const { owner, candidate, job, writtenCase, documents, attempt, page } = await invited()
    const me = browser(client, candidate)
    const team = browser(client, owner)
    await me.post(`${page}/start`, startWith())
    await writtenCase.merge({ text: 'NEW-TEXT', minutes: 15, enabled: false }).save()
    for (const { id } of documents) {
      await team.delete(`/employer/jobs/${job.id}/case/documents/${id}`)
    }
    await addDocument(job.id, 'New one', { body: 'NEW-DOCUMENT' })

    const { attempt: shown } = await me.props(page)
    assert.include(shown.task.html, 'TASK-TEXT')
    assert.equal(shown.minutes, 60)
    assert.deepEqual(
      shown.task.documents.map((row: { title: string }) => row.title),
      ['Letter', 'Prices']
    )
    const now = await team.set(`/employer/jobs/${job.id}/case`)
    assert.lengthOf(now.documents, 1)
    await answers(me.get(shown.task.documents[1].file.url), 200)

    // They go once nobody needs them any more.
    await sweepCaseFiles()
    assert.isTrue(await exists(documents[1].fileKey!))
    await attempt.delete()
    await sweepCaseFiles()
    assert.isFalse(await exists(documents[1].fileKey!))
    assert.isNull(await CaseDocument.find(documents[0].id))
  })

  test('goes on when the advert closes, and stops with the application or on hold', async ({
    client,
    assert,
  }) => {
    const { candidate, application, job, page } = await working()
    const me = browser(client, candidate)
    await job.merge({ status: 'closed' }).save()
    assert.isTrue(await me.saves(page, { text: 'one' }))

    await job.merge({ hiddenAt: DateTime.now() }).save()
    await answers(me.post(`${page}/save`, { text: 'two' }), 409)
    assert.equal(await me.attempt(page, (it) => it.block), 'hold')
    await job.merge({ hiddenAt: null }).save()

    await application.merge({ status: 'withdrawn', withdrawnAt: DateTime.now() }).save()
    const shown = await me.attempt(page)
    assert.equal(shown.block, 'closed')
    assert.isNull(shown.task)
    await answers(me.post(`${page}/save`, { text: 'three' }), 409)
  })

  test('somebody whose time ran out can be let on, with a new clock of their own', async ({
    client,
    assert,
  }) => {
    const { owner, candidate, attempt, page, teamPage } = await finished({ endReason: 'time' })
    const me = browser(client, candidate)
    await browser(client, owner).post(teamPage)
    const { attempt: paused } = await me.props(page)
    assert.isTrue(paused.paused)
    assert.isNull(paused.task)
    assert.isFalse(await me.saves(page, { text: 'not yet' }))

    await me.post(`${page}/resume`, { moreTime: 'half' })
    await attempt.refresh()
    assert.equal(attempt.minutesAllowed, 90)
    assert.equal(await me.attempt(page, (it) => it.written.text), ANSWER.trim())
  })
})

test.group('Cases: another way', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('the team hears it without a reason, and answers', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { owner, candidate, application, attempt, page, teamPage } = await invited()
    const me = browser(client, candidate)
    const team = browser(client, owner)
    await me.post(`${page}/decline`)
    mails.assertQueued(CaseUpdateNotification, ({ event }) => event === 'declined')
    assert.propertyVal(await application.refresh(), 'status', 'new')
    const seen = await team.set(`/employer/applications/${application.id}`)
    assert.deepEqual(seen.attempt.way, { answer: null, open: true })

    await team.post(`${teamPage}/way`, { answer: 'contacted' })
    mails.assertQueuedCount(CaseWayNotification, 1)
    const { way } = await me.attempt(page)
    assert.include(way, { answer: 'contacted', canTakeBack: false })
    await me.post(`${page}/take-back`)
    assert.propertyVal(await attempt.refresh(), 'status', 'declined')

    // Both agreed on the case in the end.
    await team.post(`${teamPage}/way`, { answer: 'case' })
    await attempt.refresh()
    assert.equal(attempt.status, 'invited')
    mails.assertQueuedCount(CaseWayNotification, 2)
    await me.post(`${page}/start`, startWith())
    assert.propertyVal(await attempt.refresh(), 'status', 'active')
  })

  test('can be taken back until there is an answer, with the days that passed', async ({
    client,
    assert,
  }) => {
    const { candidate, attempt, page } = await invited({
      status: 'declined',
      declinedAt: DateTime.now().minus({ days: 4 }),
      expiresAt: DateTime.now().minus({ days: 1 }),
    })
    await browser(client, candidate).post(`${page}/take-back`)
    await attempt.refresh()
    assert.equal(attempt.status, 'invited')
    assert.approximately(attempt.expiresAt.diffNow('days').days, 3, 0.1)
  })

  test('in the middle of it the team reads what is there', async ({ client, assert }) => {
    const { owner, candidate, attempt, page, teamPage } = await working({ answer: ANSWER })
    await browser(client, candidate).post(`${page}/decline`)
    await attempt.refresh()
    assert.equal(attempt.status, 'declined')
    assert.isNull(attempt.clockStartedAt)
    const team = browser(client, owner)
    assert.equal(await team.report(teamPage, (it) => it.answer), ANSWER)

    await team.post(`${teamPage}/way`, { answer: 'case' })
    const { attempt: shown } = await browser(client, candidate).props(page)
    assert.isTrue(shown.paused)
  })

  test('the team is reminded once, and not after an answer', async ({ assert }) => {
    const { mails } = mail.fake()
    const declinedAt = DateTime.now().minus({ days: 4 })
    await invited({ status: 'declined', declinedAt })
    await invited({ status: 'declined', declinedAt, wayAnswer: 'contacted' })
    await invited({ status: 'declined', declinedAt: DateTime.now().minus({ days: 1 }) })
    assert.include(await tendCases(), { reminded: 1 })
    assert.include(await tendCases(), { reminded: 0 })
    mails.assertQueuedCount(CaseUpdateNotification, 1)
  })
})

test.group('Cases: reading', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('nothing is readable before it is over', async ({ client, assert }) => {
    const { owner, teamPage, attempt } = await working({ answer: ANSWER })
    const team = browser(client, owner)
    const { answer } = await team.props(teamPage)
    assert.isNull(answer.report)
    await answers(team.put(`${teamPage}/points/0`, { level: 3 }), 404)
    await attempt.merge({ fileKey: await store(), fileName: 'a.pdf', fileSize: 1 }).save()
    await answers(team.get(caseFileUrl('answer', attempt.id)), 404)
  })

  test('people give levels without a model, and nothing adds them up', async ({
    client,
    assert,
  }) => {
    const { owner, application, attempt, teamPage } = await finished({ toldOfModel: false })
    fakeLlm()
    const team = browser(client, owner)
    await team.put(`${teamPage}/points/0`, {})
    await team.put(`${teamPage}/points/0`, { level: 6 })
    assert.lengthOf(await CaseLevel.all(), 0)
    await answers(team.put(`${teamPage}/points/2`, { level: 3 }), 404)
    await team.put(`${teamPage}/points/0`, { level: 5, reason: 'Asks the driver' })
    await team.put(`${teamPage}/points/1`, { level: null })
    await team.put(`${teamPage}/points/0`, { level: 4, reason: 'Asks the driver' })

    const report = await team.report(teamPage)
    assert.include(report.points[0].level, { level: 4, reason: 'Asks the driver' })
    assert.isNull(report.points[1].level.level)
    assert.equal(report.suggestions.status, 'unscored')
    assert.lengthOf(await CaseLevel.query().where('attempt_id', attempt.id), 2)
    const log = await AuditLog.query().where('action', 'case.level').orderBy('id')
    assert.deepEqual(log[0].meta, { point: 1, suggested: null, level: 5 })
    assert.propertyVal(await application.refresh(), 'status', 'new')

    await team.delete(`${teamPage}/points/0`)
    assert.isNull(await team.report(teamPage, (it) => it.points[0].level))
    const list = JSON.stringify(await team.props(`/employer/jobs/${application.jobId}/applicants`))
    assert.notInclude(list, 'POINT-ONE')
    assert.notInclude(list, 'level')
  })

  test('two people with and without more time look the same to the team', async ({
    client,
    assert,
  }) => {
    const see = async (more: object, pause: boolean) => {
      const { owner, candidate, page, teamPage, application } = await invited()
      const me = browser(client, candidate)
      await me.post(`${page}/start`, startWith(more))
      if (pause) {
        await me.post(`${page}/break`)
        await me.post(`${page}/back`)
      }
      await me.post(`${page}/hand-in`, { text: ANSWER })
      const team = browser(client, owner)
      const { answer } = await team.props(teamPage)
      const shown = JSON.stringify([
        answer.attempt,
        Object.keys(answer.report),
        await team.set(`/employer/applications/${application.id}`),
      ])
      assert.notMatch(shown, /T\d\d:\d\d|seconds|allowed|break/i)
      return shown
    }
    assert.equal(await see({}, false), await see({ moreTime: 'double', always: true }, true))
  })

  test('each role sees what it may, and an interviewer nothing of the case', async ({
    client,
    assert,
  }) => {
    const { company, job, application, attempt, documents, teamPage } = await finished({
      fileKey: await store(),
      fileName: 'SECRET-FILE.pdf',
      fileSize: 5,
    })
    await CaseLevel.create({
      attemptId: attempt.id,
      point: 0,
      level: 2,
      reason: 'SECRET-REASON',
      givenAt: DateTime.now(),
    })
    const answerFile = caseFileUrl('answer', attempt.id)
    const documentFile = caseFileUrl('document', documents[1].id)
    const applicant = `/employer/applications/${application.id}`
    const setup = `/employer/jobs/${job.id}/case`

    const expected: Record<MemberRole, { read: boolean; setUp: boolean }> = {
      owner: { read: true, setUp: true },
      recruiter: { read: true, setUp: true },
      hiring_manager: { read: true, setUp: true },
      interviewer: { read: false, setUp: false },
    }
    for (const [role, { read, setUp }] of Object.entries(expected)) {
      const user = await addMember(company, role as MemberRole)
      if (role === 'hiring_manager') await assignAdvert(company, user, job)
      if (role === 'interviewer') await assignApplicant(company, user, application)
      const member = browser(client, user)
      const refused = role === 'interviewer' ? 403 : 404
      await answers(member.get(teamPage), read ? 200 : refused)
      await answers(member.get(answerFile), read ? 200 : 404)
      await answers(member.get(documentFile), setUp ? 200 : 404)
      await answers(member.get(setup), setUp ? 200 : refused)
      await answers(member.put(`${teamPage}/points/1`, { level: 3 }), read ? 302 : refused)
      const page = await member.get(applicant)
      page.assertStatus(200)
      if (!read) assert.notMatch(page.text(), /SECRET|broken parcel|writtenCase|POINT-ONE/)
    }

    // A hiring manager of another advert.
    const elsewhere = await addMember(company, 'hiring_manager')
    await assignAdvert(company, elsewhere, await createJob(company))
    const other = browser(client, elsewhere)
    await answers(other.get(teamPage), 404)
    await answers(other.get(answerFile), 404)
    await answers(other.get(documentFile), 404)
    // And another company.
    const strangers = await createCompany()
    const stranger = browser(client, strangers.owner)
    await answers(stranger.get(teamPage), 404)
    await answers(stranger.get(answerFile), 404)
    await answers(stranger.post(teamPage), 404)
  })

  test('files are downloads behind a signature, and the rights are asked each time', async ({
    client,
    assert,
  }) => {
    const { owner, candidate, documents, attempt, page } = await working({
      fileKey: await store(),
      fileName: 'Résumé "x".pdf',
      fileSize: 5,
    })
    const me = browser(client, candidate)
    const { task, written } = await me.attempt(page)
    const file = await me.get(task.documents[1].file.url)
    file.assertStatus(200)
    assert.equal(file.header('content-type'), 'application/pdf')
    assert.match(file.header('content-disposition')!, /^attachment; filename="prices\.pdf"/)
    assert.equal(file.header('x-content-type-options'), 'nosniff')
    assert.include(file.header('cache-control'), 'no-store')
    const own = await me.get(written.file.url)
    own.assertStatus(200)
    assert.match(own.header('content-disposition')!, /^attachment; filename="R_sum_ /)

    const url = written.file.url as string
    await answers(client.get(url), 404)
    await answers(me.get(url.replace(/signature=[^&]+/, 'signature=abc')), 404)
    await answers(browser(client, await createUser()).get(url), 404)
    await answers(me.get(caseFileUrl('document', documents[0].id)), 404)

    // Over: the documents are gone for the candidate, their own file is not.
    await handIn(await reload(attempt), null)
    await answers(me.get(task.documents[1].file.url), 404)
    await answers(me.get(url), 200)
    const team = browser(client, owner)
    await answers(team.get(url), 200)
    await db.from('company_members').where('user_id', owner.id).delete()
    await answers(team.get(url), 404)
  })
})

test.group('Cases: suggestions of a model', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('quotes have to be in the answer, and a point without one has no score', async ({
    client,
    assert,
  }) => {
    const { owner, attempt, teamPage } = await finished()
    fakeLlm().answer('scoring', FIRST, good('TASK-TEXT: answer the customer', 5))
    assert.deepEqual(await suggestAll(), ['suggested'])
    const report = await browser(client, owner).report(teamPage)
    assert.equal(report.points[0].suggestion.score, 4)
    assert.deepEqual(report.points[0].suggestion.quotes, FIRST.quotes)
    assert.include(report.points[1].suggestion, { score: null, gap: 'no_evidence' })
    assert.lengthOf(report.points[1].suggestion.quotes, 0)

    const row = await CaseSuggestion.findByOrFail('attemptId', attempt.id)
    assert.equal(row.instructions, 1)
    assert.deepEqual(await suggestAll(), [])
  })

  test('the model hears nothing about who, when and how long', async ({ assert }) => {
    const { application } = await finished({ secondsUsed: 1234 })
    await application.merge({ candidatePhone: '+44 7700 900123' }).save()
    const llm = fakeLlm().answer('scoring', FIRST, SECOND)
    await suggestAll()
    assert.lengthOf(llm.calls, 2)
    for (const { prompt } of llm.calls) {
      assert.include(prompt, 'TASK-TEXT')
      assert.include(prompt, 'LETTER-TEXT')
      assert.include(prompt, 'I would ask the driver')
      assert.notMatch(prompt, /\bAna\b|\bPop\b|1234|60 min|7700|prices\.pdf/i)
    }
    assert.include(llm.calls[0].prompt, 'POINT-ONE')
    assert.notInclude(llm.calls[0].prompt, 'POINT-TWO')
  })

  test('nobody who was not told, or whose case says no, is read by a model', async ({
    client,
    assert,
  }) => {
    const { owner, teamPage } = await finished({ toldOfModel: false })
    await finished().then(({ writtenCase }) => writtenCase.merge({ suggestsScores: false }).save())
    await finished().then(({ application }) => application.merge({ status: 'rejected' }).save())
    await finished({ answer: ' \n - ' })
    await working({ answer: ANSWER })
    const llm = fakeLlm()
    assert.equal(await queueSuggestions(), 0)
    const team = browser(client, owner)
    await team.post(`${teamPage}/suggestions`)
    await drainJobs()
    assert.lengthOf(llm.calls, 0)
    const { suggestions } = await team.report(teamPage)
    assert.equal(suggestions.status, 'unscored')
    assert.isFalse(suggestions.canSuggest)
  })

  test('says that no model reads it when none is set up, and then none ever does', async ({
    client,
    assert,
  }) => {
    fakeLlm({ available: false })
    const { candidate, attempt, page } = await invited()
    const me = browser(client, candidate)
    const { modelReads } = await me.attempt(page)
    assert.isFalse(modelReads)
    await me.post(`${page}/start`, startWith({ modelReads }))
    await me.post(`${page}/hand-in`, { text: ANSWER })
    assert.propertyVal(await attempt.refresh(), 'toldOfModel', false)
    fakeLlm()
    assert.equal(await queueSuggestions(), 0)
  })

  test('reads the text of a file, and quotes from it', async ({ client, assert }) => {
    const fileKey = await store()
    const { text } = await readPdfText(() => readMedia(fileKey))
    // A whole sentence, and not the name or an address, which are taken out.
    const [line] = text.match(/\b[a-z][a-z ,]{40,}/g)!
    const { owner, teamPage } = await finished({
      answer: null,
      fileKey,
      fileName: 'a.pdf',
      fileSize: 1,
    })
    fakeLlm().answer('scoring', good(line.trim()), good(line.trim()))
    assert.deepEqual(await suggestAll(), ['suggested'])
    const report = await browser(client, owner).report(teamPage)
    assert.isNull(report.answer)
    assert.equal(report.file.name, 'a.pdf')
    assert.equal(report.points[0].suggestion.score, 4)
  })

  test('a file without readable text gets no suggestions, and the page says so', async ({
    client,
    assert,
  }) => {
    const llm = fakeLlm()
    for (const [name, reason] of [
      ['cvs/scan.pdf', /no text in the file/],
      ['cvs/password.pdf', /password/],
    ] as const) {
      const { owner, attempt, teamPage } = await finished({
        fileKey: await store(name),
        fileName: 'a.pdf',
        fileSize: 1,
      })
      assert.deepEqual(await suggestAll(), ['unreadable'])
      const team = browser(client, owner)
      const { suggestions, points } = await team.report(teamPage)
      assert.include(suggestions, { status: 'unreadable', canSuggest: false, shown: false })
      assert.match(suggestions.unreadable, reason)
      assert.isNull(points[0].suggestion)
      // It is not tried again, and people can still give levels.
      assert.deepEqual(await suggestAll(), [])
      await team.put(`${teamPage}/points/0`, { level: 3 })
      assert.exists(await CaseLevel.findBy('attemptId', attempt.id))
    }
    assert.lengthOf(llm.calls, 0)
  })

  test('levels of people stay when a model reads it again, and a second click asks once', async ({
    client,
    assert,
  }) => {
    const { owner, attempt, teamPage } = await finished()
    const llm = fakeLlm().answer('scoring', FIRST, SECOND)
    await suggestAll()
    const team = browser(client, owner)
    await team.put(`${teamPage}/points/0`, { level: 1, reason: 'Mine' })
    const { round } = await team.report(teamPage, (it) => it.suggestions)
    assert.equal(round, 1)

    llm.answer('scoring', good('because it broke twice', 5), SECOND)
    await team.post(`${teamPage}/suggestions`, { replaces: round })
    await team.post(`${teamPage}/suggestions`, { replaces: round })
    assert.equal(await team.report(teamPage, (it) => it.suggestions.status), 'running')
    await drainJobs()
    // From a page that shows the first ones.
    await team.post(`${teamPage}/suggestions`, { replaces: round })
    await drainJobs()
    assert.lengthOf(llm.calls, 4)

    const report = await team.report(teamPage)
    assert.include(report.points[0].level, { level: 1, reason: 'Mine' })
    assert.equal(report.points[0].suggestion.score, 5)
    const row = await CaseSuggestion.findByOrFail('attemptId', attempt.id)
    assert.equal(row.round, 2)
    const [entry] = await AuditLog.query().where('action', 'case.level')
    assert.deepEqual(entry.meta, { point: 1, suggested: 4, level: 1 })
  })

  test('a model that fails is asked again later, and in the end by a person', async ({
    client,
    assert,
  }) => {
    const { owner, attempt, teamPage } = await finished()
    fakeLlm().answer('scoring', new LlmFailed('timeout') as never)
    await suggestAll()
    const row = await CaseSuggestion.findByOrFail('attemptId', attempt.id)
    assert.equal(row.tries, 1)
    assert.isNull(row.points)
    assert.deepEqual(await suggestAll(), [])
    const team = browser(client, owner)
    const { suggestions } = await team.report(teamPage)
    assert.include(suggestions, { status: 'retrying', canSuggest: true, shown: false })

    await row.merge({ tries: 5, nextTryAt: null }).save()
    assert.deepEqual(await suggestAll(), [])
    assert.equal(await team.report(teamPage, (it) => it.suggestions.status), 'failed')
  })

  test('nothing is stored when the candidate goes on or is gone meanwhile', async ({ assert }) => {
    const { attempt } = await finished({ endReason: 'time' })
    await queueSuggestions()
    fakeLlm().answer('scoring', FIRST, SECOND)
    await attempt
      .merge({ status: 'active', endReason: null, finishedAt: null, clockStartedAt: null })
      .save()
    await drainJobs()
    assert.lengthOf(await CaseSuggestion.all(), 0)
  })

  test('suggestions about an earlier answer are marked and made again', async ({
    client,
    assert,
  }) => {
    const { owner, attempt, teamPage } = await finished({ endReason: 'time' })
    fakeLlm().answer('scoring', FIRST, SECOND, FIRST, SECOND)
    await suggestAll()
    const team = browser(client, owner)
    await team.put(`${teamPage}/points/0`, { level: 2 })
    await CaseLevel.query().update({ givenAt: DateTime.now().minus({ minutes: 1 }) })
    await attempt.refresh()
    await attempt.merge({ finishedAt: DateTime.now(), answer: `${ANSWER} More.` }).save()
    const report = await team.report(teamPage)
    assert.isFalse(report.suggestions.current)
    assert.isTrue(report.points[0].level.beforeEnd)
    assert.deepEqual(await suggestAll(), ['suggested'])
    assert.isTrue(await team.report(teamPage, (it) => it.suggestions.current))
  })
})

test.group('Cases: deleting', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('the answer, its file and all about it go with the account', async ({ assert }) => {
    const { candidate, application, documents } = await finished({
      fileKey: await store(),
      fileName: 'a.pdf',
      fileSize: 1,
    })
    fakeLlm().answer('scoring', good('x'.repeat(30)), good('x'.repeat(30)))
    const { fileKey, id } = await CaseAttempt.findByOrFail('applicationId', application.id)
    await suggestAll()
    await CaseLevel.create({ attemptId: id, point: 0, level: 2, givenAt: DateTime.now() })
    await deleteAccount(candidate)
    assert.isNull(await CaseAttempt.find(id))
    assert.lengthOf(await CaseSuggestion.all(), 0)
    assert.lengthOf(await CaseLevel.all(), 0)
    assert.isFalse(await exists(fileKey!))
    assert.isTrue(await exists(documents[1].fileKey!))
  })

  test('files without a row are deleted after a day', async ({ assert }) => {
    const { utimes } = await import('node:fs/promises')
    const { documents } = await invited()
    const old = await store()
    const fresh = await store()
    const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000)
    await utimes(mediaPath(old), yesterday, yesterday)
    await utimes(mediaPath(documents[1].fileKey!), yesterday, yesterday)
    await sweepCaseFiles()
    assert.isNull(await mediaSize(old))
    assert.isNotNull(await mediaSize(fresh))
    assert.isNotNull(await mediaSize(documents[1].fileKey!))
  })
})

/** What happens at the same time needs connections of its own. */
test.group('Cases: at the same time', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.teardown(async () => {
    mail.restore()
    await removeCommitted(companies, users)
  })

  test('handing in twice, saving and inviting twice end up as one', async ({ assert }) => {
    const { mails } = mail.fake()
    const set = await working()
    companies.push(set.company)
    users.push(set.owner, set.candidate)
    const results = await Promise.all([
      handIn(await reload(set.attempt), 'A final answer.'),
      handIn(await reload(set.attempt), 'A final answer.'),
      saveText(await reload(set.attempt), 'A final answer.'),
    ])
    assert.sameMembers(
      results.slice(0, 2).map((result) => String(result)),
      ['handed_in', 'over']
    )
    mails.assertQueuedCount(CaseUpdateNotification, 1)

    const other = await createApplication(set.job)
    users.push(await User.findOrFail(other.candidateId))
    await other.load('job')
    const invitations = await Promise.allSettled([
      invite(other, set.owner),
      invite(other, set.owner),
    ])
    assert.lengthOf(
      invitations.filter((one) => one.status === 'fulfilled'),
      1
    )
  })
})

const reload = ({ id }: CaseAttempt) =>
  CaseAttempt.query()
    .where('id', id)
    .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
    .firstOrFail()

async function memberIdOf(company: Company, user: User) {
  const row = await db
    .from('company_members')
    .where({ company_id: company.id, user_id: user.id })
    .firstOrFail()
  return row.id as number
}
async function assignAdvert(company: Company, user: User, job: Job) {
  const member = await memberIdOf(company, user)
  await db.table('company_member_adverts').insert({ member_id: member, job_id: job.id })
}
async function assignApplicant(company: Company, user: User, application: Application) {
  const member = await memberIdOf(company, user)
  await db
    .table('company_member_applicants')
    .insert({ member_id: member, application_id: application.id })
}
