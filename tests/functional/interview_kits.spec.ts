import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient, ApiResponse } from '@japa/api-client'
import type Application from '#models/application'
import AuditLog from '#models/audit_log'
import type Company from '#models/company'
import Interview from '#models/interview'
import InterviewForm from '#models/interview_form'
import InterviewGuide from '#models/interview_guide'
import InterviewKit from '#models/interview_kit'
import InterviewScorecard from '#models/interview_scorecard'
import Job from '#models/job'
import User from '#models/user'
import { API_SCOPE_KEYS } from '#domain/public_api'
import type { FormContent, KitTopic } from '#domain/interview_kit'
import { deleteAccount } from '#services/account_deletion'
import { createHouseCompany } from '#services/house_service'
import {
  FormRefused,
  beginForm,
  correctForm,
  dropDraftsOfAbsent,
  readForms,
  readWithoutForm,
  saveDraft,
  sendForm,
} from '#services/interview_form_service'
import { issueToken } from '#services/public_api/tokens'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  removeCommitted,
} from '#tests/helpers'

const TOPICS: KitTopic[] = [
  { title: 'APIs', lookFor: 'Real numbers', questions: ['What broke first?'] },
  { title: 'Code review', lookFor: null, questions: [] },
]

/** What a colleague wrote. A leak is found by SECRET_WORDS, which stand nowhere else. */
const SECRET: FormContent = {
  answers: [
    { level: 'partly', note: 'SECRET-NOTE' },
    { level: 'missing', note: '' },
  ],
  recommendation: 'no',
  reason: 'SECRET-REASON',
}
const SECRET_WORDS = [
  'SECRET',
  'Only partly shown',
  'Do not go on',
  'Rather not go on',
  'rather_no',
]
const OTHER: FormContent = {
  answers: [
    { level: 'clear', note: 'Named the traffic.' },
    { level: 'not_asked', note: '' },
  ],
  recommendation: 'yes',
  reason: 'Knows the trade.',
}

const saveOf = (content: FormContent, stamp: Partial<{ base: number; version: number }> = {}) => ({
  base: 0,
  version: 1,
  tab: 'tab-of-a-test',
  content,
  ...stamp,
})

async function setup() {
  const { company, owner } = await createCompany()
  const writer = await addMember(company)
  const colleague = await addMember(company)
  const job = await createJob(company)
  await InterviewKit.create({ jobId: job.id, topics: TOPICS })
  const candidate = await createUser({ fullName: 'Ana Pop' })
  const application = await createApplication(job, candidate, 'interview')
  return { company, owner, writer, colleague, job, candidate, application }
}

async function sent(application: Application, author: User, content = SECRET) {
  await beginForm(application.id, author)
  await sendForm(application.id, author, saveOf(content))
  return InterviewForm.query()
    .where({ application_id: application.id, author_id: author.id })
    .firstOrFail()
}

const at = (application: Application, path = '') =>
  `/employer/applications/${application.id}${path}`

const page = async (client: ApiClient, url: string, user: User) => {
  const response = await client.get(url).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as any
}

const post = (client: ApiClient, url: string, user: User, body: object = {}) =>
  client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0)

const count = async (table: string, where: object) => {
  const [row] = await db.from(table).where(where).count('* as total')
  return Number(row.total)
}

const answers = async (request: PromiseLike<ApiResponse>, status: number) => {
  const response = await request
  response.assertStatus(status)
}

test.group('Interview kits: the kit of an advert', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const save = (client: ApiClient, job: Job, user: User, topics: object[]) =>
    client
      .put(`/employer/jobs/${job.id}/interview-kit`)
      .json({ topics })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)

  test('is written, offers the topics of the guide, and is copied with the advert', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const url = `/employer/jobs/${job.id}/interview-kit`
    const before = await page(client, url, owner)
    assert.isFalse(before.saved)
    assert.isNull(before.guide)
    assert.isAbove(before.topics.length, 0)

    await InterviewGuide.create({
      jobId: job.id,
      enabled: false,
      inviteEveryone: false,
      introduction: null,
      topics: [{ title: 'From the guide', lookFor: 'Something' }],
      minutes: 30,
      maxQuestions: 9,
    })
    const withGuide = await page(client, url, owner)
    assert.deepEqual(withGuide.guide, [
      { title: 'From the guide', lookFor: 'Something', questions: [] },
    ])

    const response = await save(client, job, owner, [
      { title: ' APIs ', lookFor: 'Real numbers', questions: ['What broke first?'] },
      { title: 'Code review', lookFor: '', questions: [] },
    ])
    response.assertStatus(302)
    assert.isNotNull(response.flashMessage('success'))
    const after = await page(client, url, owner)
    assert.deepEqual(after.topics, TOPICS)
    assert.lengthOf(await AuditLog.query().where('action', 'interview.kit'), 1)

    await post(client, `/employer/jobs/${job.id}/duplicate`, owner)
    const copy = await Job.query().where('company_id', company.id).orderBy('id', 'desc').first()
    assert.notEqual(copy!.id, job.id)
    const copied = await InterviewKit.findByOrFail('jobId', copy!.id)
    assert.deepEqual(copied.topics, TOPICS)
  })

  test('is refused with a reason', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const good = { title: 'APIs', questions: [] }
    for (const topics of [
      [],
      Array.from({ length: 9 }, (_, index) => ({ title: `Topic ${index}` })),
      [{ title: 'x' }],
      [good, { ...good, title: 'apis' }],
      [{ ...good, questions: Array(7).fill('Why?') }],
      [{ ...good, questions: ['w'.repeat(301)] }],
    ]) {
      const response = await save(client, job, owner, topics)
      response.assertStatus(302)
      assert.isNotEmpty(response.flashMessage('errorsBag'))
    }
    assert.isNull(await InterviewKit.findBy('jobId', job.id))
  })

  test('belongs to the company', async ({ client }) => {
    const { job, application } = await setup()
    const { owner: stranger } = await createCompany()
    await answers(save(client, job, stranger, [{ title: 'Mine now' }]), 404)
    for (const path of [
      `/employer/jobs/${job.id}/interview-kit`,
      at(application, '/form'),
      at(application, '/forms'),
      at(application, '/forms.csv'),
    ]) {
      await answers(client.get(path).withInertia().loginAs(stranger), 404)
    }
    for (const path of [
      '/form',
      '/form/save',
      '/form/send',
      '/form/corrections',
      '/forms/reading',
    ]) {
      await answers(post(client, at(application, path), stranger, saveOf(OTHER)), 404)
    }
  })
})

test.group('Interview kits: writing a form', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('begin, save, send, and only then read the others', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { application, writer, colleague } = await setup()
    await sent(application, writer)

    const url = at(application, '/form')
    await answers(post(client, url, colleague), 302)
    // A second click finds the same form.
    await post(client, url, colleague)
    assert.equal(await count('interview_forms', { author_id: colleague.id }), 1)

    const draft: FormContent = { ...OTHER, recommendation: null, reason: '' }
    const saved = await post(client, `${url}/save`, colleague, saveOf(draft))
    saved.assertStatus(200)
    assert.deepEqual(saved.body(), { saved: 1 })
    const own = await page(client, url, colleague)
    assert.deepEqual(own.form.content, draft)
    assert.equal(own.form.version, 1)

    // With gaps it is not sent, and nothing opens.
    const early = await post(
      client,
      `${url}/send`,
      colleague,
      saveOf(draft, { base: 1, version: 2 })
    )
    early.assertStatus(409)
    assert.include(early.body().error, 'recommend')
    await answers(client.get(at(application, '/forms')).loginAs(colleague).redirects(0), 302)

    const last = saveOf(OTHER, { base: 1, version: 3 })
    await answers(post(client, `${url}/send`, colleague, last), 200)
    // The answer got lost and the button is pressed again.
    await answers(post(client, `${url}/send`, colleague, last), 200)
    assert.lengthOf(
      await AuditLog.query().where('action', 'interview.form_send').where('actor_id', colleague.id),
      1
    )

    const all = await page(client, at(application, '/forms'), colleague)
    assert.deepEqual(
      all.forms.map((form: any) => [form.name, form.mine, form.recommendation]),
      [
        [writer.fullName, false, 'Do not go on'],
        [colleague.fullName, true, 'Go on with this applicant'],
      ]
    )
    assert.deepEqual(
      all.topics.map((topic: any) => [topic.title, topic.answers.map((a: any) => a.words)]),
      [
        ['APIs', ['Only partly shown', 'Clearly shown']],
        ['Code review', ['Not shown', 'We did not talk about it']],
      ]
    )

    // Nobody is moved and nobody is told.
    await application.refresh()
    assert.equal(application.status, 'interview')
    mails.assertNoneSent()
    mails.assertNoneQueued()
    mail.restore()
  })

  test('a sent form is not changed any more, only corrected in the open', async ({
    client,
    assert,
  }) => {
    const { application, writer, colleague } = await setup()
    const form = await sent(application, writer)
    await sent(application, colleague, OTHER)
    const url = at(application, '/form')

    await answers(post(client, `${url}/save`, writer, saveOf(OTHER, { base: 1, version: 2 })), 409)
    await client.delete(url).withCsrfToken().loginAs(writer).redirects(0)
    await form.refresh()
    assert.deepEqual(form.content, SECRET)

    const correct = (body: object) => post(client, `${url}/corrections`, writer, body)
    await correct({ topic: 0, value: 'mostly', reason: 'He sent an example later.' })
    await correct({ value: 'unsure', reason: 'I am not certain any more.' })
    for (const refused of [
      // The same again, a level as a recommendation, a topic there is not, no reason.
      { topic: 0, value: 'mostly', reason: 'He sent an example later.' },
      { value: 'clear', reason: 'Mixed up' },
      { topic: 7, value: 'clear', reason: 'Nowhere' },
      { topic: 1, value: 'clear' },
    ]) {
      await correct(refused)
    }
    assert.equal(await count('interview_form_corrections', { form_id: form.id }), 2)

    const all = await page(client, at(application, '/forms'), colleague)
    assert.equal(all.topics[0].answers[0].words, 'Only partly shown')
    assert.equal(all.topics[0].answers[0].corrections[0].words, 'Mostly shown')
    assert.equal(all.forms[0].recommendation, 'Do not go on')
    assert.equal(all.forms[0].corrections[0].words, 'I cannot say')
    await form.refresh()
    assert.deepEqual(form.content, SECRET)

    // Somebody else's form is out of reach: the address has no place for it.
    await assert.rejects(
      () => correctForm(application.id, colleague, { topic: 0, value: 'clear', reason: 'Same' }),
      FormRefused as any
    )
  })

  test('a form keeps the kit it was begun with', async ({ client, assert }) => {
    const { application, company, job, writer, colleague } = await setup()
    await sent(application, writer)
    await beginForm(application.id, colleague)
    const kit = await InterviewKit.findByOrFail('jobId', job.id)
    await kit
      .merge({
        topics: [
          { title: 'Databases', lookFor: 'Other things', questions: [] },
          { title: 'APIs', lookFor: 'Changed meaning', questions: [] },
          { title: 'Teamwork', lookFor: null, questions: [] },
        ],
      })
      .save()

    const own = await page(client, at(application, '/form'), colleague)
    assert.deepEqual(own.form.topics, TOPICS)
    assert.isTrue(own.form.kitChanged)
    await sendForm(application.id, colleague, saveOf(OTHER))

    const late = await addMember(company)
    await sent(application, late, {
      answers: ['clear', 'mostly', 'missing'].map((level) => ({ level, note: '' })) as any,
      recommendation: 'yes',
      reason: 'Good.',
    })
    const all = await page(client, at(application, '/forms'), late)
    assert.deepEqual(
      all.topics.map((topic: any) => [
        topic.title,
        topic.answers.map((a: any) => a && [a.words, a.lookFor]),
      ]),
      [
        [
          'APIs',
          [
            ['Only partly shown', 'Real numbers'],
            ['Clearly shown', 'Real numbers'],
            ['Mostly shown', 'Changed meaning'],
          ],
        ],
        ['Code review', [['Not shown', null], ['We did not talk about it', null], null]],
        ['Databases', [null, null, ['Clearly shown', 'Other things']]],
        ['Teamwork', [null, null, ['Not shown', null]]],
      ]
    )
  })

  test('two pages with one draft do not overwrite each other', async ({ client, assert }) => {
    const { application, writer } = await setup()
    await beginForm(application.id, writer)
    const url = at(application, '/form/save')
    const save = (tab: string, base: number, version: number, reason: string) =>
      post(client, url, writer, { base, version, tab, content: { ...OTHER, reason } })
    const stored = async () => {
      const form = await InterviewForm.findByOrFail('applicationId', application.id)
      return form.content.reason
    }

    await answers(save('first-tab', 0, 1, 'one'), 200)
    const refused = await save('second-tab', 0, 1, 'two')
    refused.assertStatus(409)
    assert.equal(refused.body().stored.content.reason, 'one')
    assert.equal(refused.body().stored.version, 1)
    // The first page never got its answer, went on, and an old request comes last.
    await answers(save('first-tab', 0, 3, 'three'), 200)
    await answers(save('first-tab', 0, 2, 'late'), 409)
    assert.equal(await stored(), 'three')
    await answers(save('second-tab', 3, 4, 'chosen'), 200)
    assert.equal(await stored(), 'chosen')
  })

  test('what does not fit is refused and changes nothing', async ({ client, assert }) => {
    const { application, writer } = await setup()
    const url = at(application, '/form/save')
    // Not begun yet.
    await answers(post(client, url, writer, saveOf(OTHER)), 409)
    await beginForm(application.id, writer)
    const wrong: object[] = [
      { ...OTHER, answers: OTHER.answers.slice(1) },
      { ...OTHER, answers: [{ level: '5' }, { level: 'clear' }] },
      { ...OTHER, recommendation: 'hire' },
      { ...OTHER, reason: 'x'.repeat(4001) },
    ]
    for (const content of wrong) {
      const response = await post(client, url, writer, { ...saveOf(OTHER), content })
      assert.include([409, 422], response.status())
      assert.isString(response.body().error)
    }
    const form = await InterviewForm.findByOrFail('applicationId', application.id)
    assert.equal(form.version, 0)
  })

  test('no form is begun without a kit or for a closed application', async ({ client, assert }) => {
    const { application, job, writer, colleague } = await setup()
    await beginForm(application.id, writer)
    for (const status of ['withdrawn', 'rejected', 'hired'] as const) {
      await application.merge({ status }).save()
      const response = await post(client, at(application, '/form'), colleague)
      assert.include(response.flashMessage('error'), 'closed')
    }
    // What was written before the decision can still be finished.
    await sendForm(application.id, writer, saveOf(OTHER))

    await application.merge({ status: 'interview' }).save()
    await InterviewKit.query().where('job_id', job.id).delete()
    const response = await post(client, at(application, '/form'), colleague)
    assert.include(response.flashMessage('error'), 'no interview kit')
    assert.equal(await count('interview_forms', { application_id: application.id }), 1)
  })
})

test.group('Interview kits: hidden until sent', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('no page, file, log or interface tells what a form says', async ({ client, assert }) => {
    const { application, company, owner, job, writer, colleague, candidate } = await setup()
    // Over HTTP, so that the logs have what they would have.
    await beginForm(application.id, writer)
    await post(client, at(application, '/form/send'), writer, saveOf(SECRET))
    await post(client, at(application, '/form/corrections'), writer, {
      value: 'rather_no',
      reason: 'SECRET-CORRECTION',
    })
    const form = await InterviewForm.findByOrFail('authorId', writer.id)
    assert.isNotNull(form.sentAt)
    assert.equal(await count('interview_form_corrections', { form_id: form.id }), 1)
    // With a draft of one's own nothing more is shown than without.
    await beginForm(application.id, colleague)

    const { token } = await issueToken(company, owner, {
      name: 'HR',
      scopes: API_SCOPE_KEYS,
      expiresAt: null,
    })
    const admin = await createUser({ role: 'admin' })
    const seen: Array<[string, string]> = []
    const look = async (path: string, user: User, inertia = true) => {
      const request = client.get(path).loginAs(user)
      const response = await (inertia ? request.withInertia() : request)
      seen.push([path, response.text() + JSON.stringify(response.headers())])
      return response
    }
    for (const viewer of [owner, colleague]) {
      for (const path of [
        at(application),
        at(application, '/form'),
        at(application, '/forms'),
        at(application, '/talk'),
        `/employer/jobs/${job.id}/applicants`,
        `/employer/jobs/${job.id}/applicants?sort=match`,
        `/employer/jobs/${job.id}/shortlist`,
        `/employer/jobs/${job.id}/interview-kit`,
        '/employer/activity',
        '/employer/hiring',
        '/employer',
        '/notifications',
      ]) {
        await look(path, viewer)
      }
      for (const path of [
        at(application, '/forms.csv'),
        `/employer/jobs/${job.id}/applicants.csv`,
        '/employer/hiring.csv',
      ]) {
        await look(path, viewer, false)
      }
    }
    await look('/admin/audit', admin)
    await look(`/applications/${application.id}`, candidate)
    await look('/applications', candidate)
    for (const path of ['applications', `applications/${application.id}`, 'jobs']) {
      const response = await client
        .get(`/api/v1/${path}`)
        .header('authorization', `Bearer ${token}`)
      response.assertStatus(200)
      seen.push([path, response.text()])
    }
    for (const table of ['webhook_deliveries', 'background_jobs', 'audit_logs', 'notifications']) {
      seen.push([table, JSON.stringify(await db.from(table).select('*'))])
    }
    for (const [path, text] of seen) {
      for (const secret of SECRET_WORDS) assert.notInclude(text, secret, path)
    }

    // What they do learn, to the letter.
    const card = await page(client, at(application), owner)
    assert.deepEqual(card.interviewForms, {
      own: 'none',
      reads: false,
      mayRead: false,
      sent: 1,
      block: null,
    })
    const own = await page(client, at(application, '/form'), colleague)
    assert.sameMembers(Object.keys(own), [
      'user',
      'openReports',
      'unread',
      'companyNotice',
      'workingFor',
      'rights',
      'flash',
      'application',
      'standing',
      'scoresExist',
      'kit',
      'form',
    ])
    assert.deepEqual(own.standing, {
      own: 'draft',
      reads: false,
      mayRead: false,
      sent: 1,
      block: null,
    })
    assert.notEqual(own.form.id, form.id)
    // Nobody hears of somebody else's draft.
    const writers = await page(client, at(application, '/forms'), writer)
    assert.lengthOf(writers.forms, 1)
    assert.notInclude(JSON.stringify(writers), colleague.fullName)
  })

  test('the log says who sent a form and nothing about it', async ({ client, assert }) => {
    const { application, job, writer } = await setup()
    await beginForm(application.id, writer)
    await post(client, at(application, '/form/send'), writer, saveOf(SECRET))
    await post(client, at(application, '/form/corrections'), writer, {
      value: 'unsure',
      reason: 'Changed my mind',
    })
    const log = await AuditLog.query().where('actor_id', writer.id)
    assert.deepEqual(
      log.map(({ action, meta }) => [action, meta]),
      [['interview.form_send', { job: job.id }]]
    )
  })

  test('reading without a form is for good', async ({ client, assert }) => {
    const { application, writer, owner, colleague } = await setup()
    // While nothing was sent the choice can be taken back.
    await beginForm(application.id, owner)
    const reading = at(application, '/forms/reading')
    await post(client, reading, owner)
    await post(client, reading, owner)
    assert.equal(await count('interview_form_readers', { user_id: owner.id }), 1)
    assert.equal(await count('interview_forms', { author_id: owner.id }), 0)
    await client.delete(reading).withCsrfToken().loginAs(owner).redirects(0)
    assert.equal(await count('interview_form_readers', { user_id: owner.id }), 0)

    await sent(application, writer)
    await post(client, reading, owner)
    const all = await page(client, at(application, '/forms'), owner)
    assert.include(JSON.stringify(all), 'SECRET-NOTE')
    assert.deepEqual(all.readers, [owner.fullName])

    const back = await client.delete(reading).withCsrfToken().loginAs(owner).redirects(0)
    assert.isString(back.flashMessage('error'))
    const begin = await post(client, at(application, '/form'), owner)
    assert.include(begin.flashMessage('error'), 'without writing one')
    assert.equal(await count('interview_forms', { author_id: owner.id }), 0)

    // The others see who reads, and whoever has written has no use for it.
    await sent(application, colleague, OTHER)
    const seen = await page(client, at(application, '/forms'), colleague)
    assert.deepEqual(seen.readers, [owner.fullName])
    const refused = await post(client, reading, colleague)
    assert.isString(refused.flashMessage('error'))
    assert.equal(await count('interview_form_readers', { application_id: application.id }), 1)
  })

  test('the choice is about one applicant', async ({ assert }) => {
    const { application, job, writer, owner } = await setup()
    await sent(application, writer)
    const other = await createApplication(job)
    await sent(other, writer)
    await readWithoutForm(application.id, owner)
    assert.lengthOf((await readForms(application.id, owner))!, 1)
    assert.isNull(await readForms(other.id, owner))
  })
})

test.group('Interview kits: next to the model, and as a file', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function scored(application: Application) {
    const finishedAt = DateTime.now().minus({ days: 1 }).startOf('second')
    const interview = await Interview.create({
      applicationId: application.id,
      status: 'finished',
      endReason: 'complete',
      guide: {
        introduction: null,
        topics: [
          { title: 'apis', lookFor: null },
          { title: 'Teamwork', lookFor: null },
        ],
        minutes: 30,
        maxQuestions: 9,
      },
      termsVersion: 5,
      expiresAt: finishedAt,
      consentedAt: finishedAt,
      startedAt: finishedAt,
      finishedAt,
    })
    await InterviewScorecard.create({
      interviewId: interview.id,
      topics: [
        { title: 'apis', score: 4, gap: null, reason: 'Names numbers.', quotes: ['900 a second'] },
        { title: 'Teamwork', score: null, gap: 'undecided', reason: null, quotes: [] },
      ],
      interviewFinishedAt: finishedAt,
      scoredAt: finishedAt,
      model: 'fake-model',
      tries: 0,
    })
  }

  test('topics that match stand together and nothing is added up', async ({ client, assert }) => {
    const { application, writer, colleague } = await setup()
    await scored(application)
    await sent(application, writer)
    const own = await page(client, at(application, '/form'), colleague)
    // Said, not shown.
    assert.isTrue(own.scoresExist)
    assert.notInclude(JSON.stringify(own), 'Names numbers')

    const all = await page(client, at(application, '/forms'), writer)
    assert.deepEqual(
      all.topics.map((topic: any) => [
        topic.title,
        topic.suggested?.score ?? null,
        topic.answers.map((answer: any) => answer?.words ?? null),
      ]),
      [
        ['APIs', 4, ['Only partly shown']],
        ['Code review', null, ['Not shown']],
        ['Teamwork', null, [null]],
      ]
    )
    assert.notMatch(JSON.stringify(Object.keys(all)), /average|total|sum|rank/i)
    // The page of the applicant has the scorecard as before.
    const applicant = await page(client, at(application), colleague)
    assert.equal(applicant.scorecard.card.topics[0].score, 4)
  })

  test('the file has what was sent, for those who may read it', async ({ client, assert }) => {
    const { application, writer, colleague, owner } = await setup()
    await scored(application)
    await sent(application, writer, { ...SECRET, reason: '=SUM(A1)' })
    await correctForm(application.id, writer, {
      topic: 0,
      value: 'mostly',
      reason: 'An example came later.',
    })
    await beginForm(application.id, colleague)
    await saveDraft(application.id, colleague, saveOf({ ...OTHER, reason: 'DRAFT-REASON' }))

    const url = at(application, '/forms.csv')
    await answers(client.get(url).loginAs(owner).redirects(0), 302)
    const file = await client.get(url).loginAs(writer)
    file.assertStatus(200)
    file.assertHeader('cache-control', 'private, no-store')
    const text = file.text()
    const rows = text.trim().split('\r\n')
    assert.lengthOf(rows, 4)
    assert.include(rows[1], `Ana Pop,Backend Developer,${writer.fullName},`)
    assert.include(rows[1], 'APIs,Real numbers,Only partly shown,SECRET-NOTE,')
    assert.include(rows[1], 'Mostly shown (An example came later.)')
    assert.include(rows[3], "Recommendation,,Do not go on,'=SUM(A1),")
    assert.notInclude(text, 'DRAFT-REASON')
    assert.notInclude(text, colleague.fullName)
    assert.notInclude(text, 'Names numbers')
    assert.lengthOf(await AuditLog.query().where('action', 'interview.form_export'), 1)
  })
})

test.group('Interview kits: people who go', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a member who is removed or leaves keeps the sent form and loses the draft', async ({
    client,
    assert,
  }) => {
    const { application, job, company, owner, writer, colleague } = await setup()
    const second = await createApplication(job)
    await sent(application, writer)
    await beginForm(second.id, writer)
    await beginForm(second.id, colleague)
    await beginForm(second.id, owner)

    const seat = await db.from('company_members').where('user_id', writer.id).first()
    await client
      .delete(`/employer/company/members/${seat.id}`)
      .withCsrfToken()
      .loginAs(owner)
      .redirects(0)
    assert.equal(await count('company_members', { company_id: company.id }), 2)
    assert.equal(await count('interview_forms', { author_id: writer.id }), 1)
    await answers(client.get(at(application, '/form')).loginAs(writer), 403)

    await post(client, '/employer/company/leave', colleague)
    assert.equal(await count('company_members', { company_id: company.id }), 1)
    assert.equal(await count('interview_forms', { author_id: colleague.id }), 0)
    // Those who stay keep theirs.
    assert.equal(await count('interview_forms', { author_id: owner.id }), 1)

    await sent(application, owner, OTHER)
    const all = await page(client, at(application, '/forms'), owner)
    assert.equal(all.forms[0].name, writer.fullName)
  })

  test('a colleague deletes their account', async ({ client, assert }) => {
    const { application, job, owner, writer } = await setup()
    const second = await createApplication(job)
    const third = await createApplication(job)
    const form = await sent(application, writer)
    await beginForm(second.id, writer)
    await readWithoutForm(third.id, writer)
    const id = writer.id
    await deleteAccount(writer)

    assert.equal(await count('interview_forms', { application_id: second.id }), 0)
    assert.equal(await count('interview_form_readers', { user_id: id }), 0)
    await form.refresh()
    assert.isNull(form.authorId)
    assert.deepEqual(form.content, SECRET)
    await sent(application, owner, OTHER)
    const all = await page(client, at(application, '/forms'), owner)
    assert.equal(all.forms[0].name, 'Former member')
    assert.isFalse(all.forms[0].mine)
  })

  test('the candidate deletes their account, and everything about them goes', async ({
    client,
    assert,
  }) => {
    const { application, job, owner, writer, colleague, candidate } = await setup()
    const other = await createApplication(job)
    await sent(other, writer)
    await sent(application, writer)
    await correctForm(application.id, writer, { topic: 0, value: 'clear', reason: 'Later' })
    await beginForm(application.id, colleague)
    await readWithoutForm(application.id, owner)
    await deleteAccount(candidate)

    assert.equal(await count('interview_forms', { application_id: application.id }), 0)
    assert.equal(await count('interview_form_readers', { application_id: application.id }), 0)
    assert.equal(await count('interview_form_corrections', {}), 0)
    assert.equal(await count('interview_forms', { application_id: other.id }), 1)

    // The page that was open meanwhile saves nothing, and nothing begins anew.
    const url = at(application, '/form')
    await answers(post(client, `${url}/save`, colleague, saveOf(OTHER)), 409)
    await answers(post(client, `${url}/send`, colleague, saveOf(OTHER)), 409)
    await post(client, url, colleague)
    await post(client, at(application, '/forms/reading'), colleague)
    assert.equal(await count('interview_forms', { application_id: application.id }), 0)
    assert.equal(await count('interview_form_readers', { application_id: application.id }), 0)
    const applicant = await page(client, at(application), owner)
    assert.equal(applicant.interviewForms.block, 'erased')
    const form = await page(client, url, colleague)
    assert.equal(form.standing.block, 'erased')
  })

  test('an admin who is none any more loses the draft with the next round', async ({ assert }) => {
    const admin = await createUser({ role: 'admin' })
    const house = (await createHouseCompany({ name: 'Our Board' }))!
    const job = await createJob(house)
    await InterviewKit.create({ jobId: job.id, topics: TOPICS })
    const application = await createApplication(job)
    await beginForm(application.id, admin)
    const { application: elsewhere, writer } = await setup()
    await beginForm(elsewhere.id, writer)

    assert.equal(await dropDraftsOfAbsent(), 0)
    await User.query().where('id', admin.id).update({ role: 'candidate' })
    assert.equal(await dropDraftsOfAbsent(), 1)
    assert.equal(await count('interview_forms', { application_id: application.id }), 0)
    assert.equal(await count('interview_forms', { application_id: elsewhere.id }), 1)
  })
})

test.group('Interview kits: at the same moment', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  group.each.teardown(() => removeCommitted(companies, users))

  test('two clicks begin one form, and nobody both sends and reads', async ({ assert }) => {
    const { company, owner, writer, colleague, candidate, application } = await setup()
    companies.push(company)
    users.push(owner, writer, colleague, candidate)
    const forms = await Promise.all([1, 2, 3].map(() => beginForm(application.id, writer)))
    assert.lengthOf(new Set(forms.map((form) => form.id)), 1)

    const outcome = await Promise.allSettled([
      sendForm(application.id, writer, { ...saveOf(OTHER), tab: randomUUID() }),
      readWithoutForm(application.id, writer),
    ])
    assert.lengthOf(
      outcome.filter(({ status }) => status === 'fulfilled'),
      1
    )
    const form = await count('interview_forms', { author_id: writer.id })
    const reader = await count('interview_form_readers', { user_id: writer.id })
    assert.equal(form + reader, 1)
  })
})
