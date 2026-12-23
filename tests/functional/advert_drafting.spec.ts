import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import AuditLog from '#models/audit_log'
import CompanyMember from '#models/company_member'
import Job from '#models/job'
import ScreeningQuestion from '#models/screening_question'
import type User from '#models/user'
import type { AdvertDraft } from '#domain/advert_draft'
import type { AdvertRemark } from '#domain/advert_check'
import { LlmFailed } from '#services/llm/index'
import { addMember, createCompany, createJob, createUser, fakeLlm } from '#tests/helpers'

const NOTES = 'Backend developer in Lisbon, two days in the office. TypeScript. Secret: Falcon.'

const ANSWER = {
  title: 'Backend Developer',
  description:
    '## The role\n\nYou build our platform <script>alert(1)</script>in Lisbon.\n\n[Apply](https://evil.example) now.\n\nWe pay €90,000 and offer [benefits].',
  tags: ['TypeScript'],
  seniority: 'expert',
  location: 'Lisbon, Portugal',
  remotePolicy: 'hybrid',
  salary: { min: 90000, max: 90000, currency: 'EUR', period: 'year' },
  questions: [{ prompt: 'What did you build last?', kind: 'text', required: true }],
}

const ADVERT = {
  title: 'Ninja wanted',
  description: 'We are a young team.\n\nYou know everything about computers.',
  questions: ['How old are you?'],
}

const post = (client: ApiClient, path: string, user: User, body: object) =>
  client
    .post(`/employer/jobs/${path}`)
    .header('accept', 'application/json')
    .json(body)
    .withCsrfToken()
    .loginAs(user)
    .redirects(0)

test.group('Drafting an advert', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a member gets a draft that fits the form, and nothing is saved', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany({ name: 'Harbour Analytics' })
    const member = await addMember(company)
    const llm = fakeLlm()
    llm.answer('drafting', ANSWER)

    const response = await post(client, 'draft', member, { notes: NOTES })
    response.assertStatus(200)
    const { draft, descriptionHtml } = response.body() as {
      draft: AdvertDraft
      descriptionHtml: string
    }
    assert.equal(draft.title, 'Backend Developer')
    assert.equal(draft.location, 'Lisbon')
    assert.isNull(draft.seniority)
    assert.isNull(draft.salary)
    assert.deepEqual(draft.notStated, ['salary'])
    assert.notInclude(draft.description, 'script')
    assert.notInclude(draft.description, 'evil')
    assert.notInclude(draft.description, '90,000')
    assert.include(draft.description, '[benefits]')
    assert.include(descriptionHtml, '<h2>The role</h2>')
    assert.notInclude(descriptionHtml, '<script')

    assert.isNull(await Job.query().where('company_id', company.id).first())
    assert.lengthOf(llm.calls, 1)
    assert.include(llm.calls[0].messages[0].content, '<untrusted label="notes">')
    assert.include(llm.calls[0].messages[0].content, 'Harbour Analytics')
    assert.notInclude(llm.calls[0].system, 'Falcon')
  })

  test('the audit log says that somebody asked, not what', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const llm = fakeLlm()
    llm.answer('drafting', ANSWER, { remarks: [] }, new LlmFailed('timeout'))
    await post(client, 'draft', owner, { notes: NOTES })
    await post(client, 'check', owner, ADVERT)
    await post(client, 'draft', owner, { notes: NOTES })

    const entries = await AuditLog.query().where('company_id', company.id).orderBy('id')
    assert.deepEqual(
      entries.map((entry) => [entry.action, entry.meta, entry.actorId]),
      [
        ['job.draft_ai', { answered: true }, owner.id],
        ['job.check_ai', { answered: true }, owner.id],
        ['job.draft_ai', { answered: false }, owner.id],
      ]
    )
  })

  test('a failure comes back as a message', async ({ client, assert }) => {
    const { owner } = await createCompany()
    const llm = fakeLlm()
    llm.answer('drafting', new LlmFailed('timeout'), 'no JSON', 'still none')
    for (const words of ['took too long', 'could not be used']) {
      const response = await post(client, 'draft', owner, { notes: NOTES })
      response.assertStatus(503)
      assert.include(response.body().message, words)
    }
    // An answer without a description worth the name.
    llm.answer('drafting', { description: `<b>${' '.repeat(5)}</b><script>${'x'.repeat(40)}` })
    const empty = await post(client, 'draft', owner, { notes: NOTES })
    empty.assertStatus(503)
  })

  test('the notes have a sensible length', async ({ client }) => {
    const { owner } = await createCompany()
    fakeLlm()
    for (const notes of ['short', 'x'.repeat(5001), undefined]) {
      const response = await post(client, 'draft', owner, { notes })
      response.assertStatus(422)
    }
  })

  test('is hidden and refused without a model', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const llm = fakeLlm({ available: ['interview'] })

    for (const page of ['new', `${job.id}/edit`]) {
      const response = await client.get(`/employer/jobs/${page}`).withInertia().loginAs(owner)
      assert.isFalse((response.inertiaProps as { canDraft: boolean }).canDraft)
    }
    const draft = await post(client, 'draft', owner, { notes: NOTES })
    draft.assertStatus(503)
    const check = await post(client, 'check', owner, ADVERT)
    check.assertStatus(503)
    assert.lengthOf(llm.calls, 0)
    assert.lengthOf(await AuditLog.query().where('company_id', company.id), 0)
  })

  test('is offered with a model, but not to unconfirmed or suspended accounts', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const llm = fakeLlm()
    const offered = async (user: User) => {
      const response = await client.get('/employer/jobs/new').withInertia().loginAs(user)
      return (response.inertiaProps as { canDraft: boolean }).canDraft
    }
    assert.isTrue(await offered(owner))

    const unconfirmed = await createUser({ role: 'employer', verified: false })
    await CompanyMember.create({ companyId: company.id, userId: unconfirmed.id, role: 'recruiter' })
    assert.isFalse(await offered(unconfirmed))
    const early = await post(client, 'draft', unconfirmed, { notes: NOTES })
    early.assertStatus(403)

    await company.merge({ suspendedAt: DateTime.now(), suspendedReason: 'Spam' }).save()
    assert.isFalse(await offered(owner))
    const suspended = await post(client, 'draft', owner, { notes: NOTES })
    suspended.assertStatus(403)
    assert.lengthOf(llm.calls, 0)
  })

  test('is for members of a company only', async ({ client, assert }) => {
    const llm = fakeLlm()
    const outsiders = [
      await createUser(),
      await createUser({ role: 'admin' }),
      await createUser({ role: 'employer' }),
    ]
    for (const user of outsiders) {
      for (const [path, body] of [
        ['draft', { notes: NOTES }],
        ['check', ADVERT],
      ] as const) {
        const response = await post(client, path, user, body)
        response.assertStatus(403)
      }
    }
    assert.lengthOf(llm.calls, 0)
  })

  test('twenty an hour for a company, whoever asks', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const colleague = await addMember(company)
    const other = await createCompany()
    const llm = fakeLlm()
    for (let i = 0; i < 20; i++) {
      llm.answer('drafting', { remarks: [] })
      const response = await post(client, 'check', i % 2 ? owner : colleague, ADVERT)
      response.assertStatus(200)
    }

    const refused = await post(client, 'draft', owner, { notes: NOTES })
    refused.assertStatus(429)
    assert.include(refused.body().errors[0].message, 'Your company has asked for a lot')

    llm.answer('drafting', { remarks: [] })
    const theirs = await post(client, 'check', other.owner, ADVERT)
    theirs.assertStatus(200)
  })
})

test.group('Checking an advert', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('returns remarks about sentences that are there', async ({ client, assert }) => {
    const { owner } = await createCompany()
    const llm = fakeLlm()
    llm.answer('drafting', {
      remarks: [
        { quote: 'a young team', kind: 'wording', comment: 'Age.', suggestion: 'We are a team.' },
        { quote: 'How old are you?', kind: 'wording', comment: 'Do not ask.', suggestion: null },
        { quote: 'Only native speakers', kind: 'wording', comment: 'Not in the advert.' },
      ],
    })
    const response = await post(client, 'check', owner, ADVERT)
    response.assertStatus(200)
    const { remarks, dropped } = response.body() as { remarks: AdvertRemark[]; dropped: number }
    assert.deepEqual(
      remarks.map((remark) => remark.quote),
      ['We are a young team.', 'How old are you?']
    )
    assert.equal(dropped, 1)
    assert.include(llm.calls[0].messages[0].content, '<untrusted label="description">')
    assert.notInclude(llm.calls[0].system, 'Ninja')
  })

  test('needs a description', async ({ client }) => {
    const { owner } = await createCompany()
    fakeLlm()
    const response = await post(client, 'check', owner, { ...ADVERT, description: 'Short' })
    response.assertStatus(422)
  })
})

test.group('Gaps and publishing', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const act = (client: ApiClient, user: User, job: Job, action: string) =>
    client
      .post(`/employer/jobs/${job.id}/${action}`)
      .header('referer', '/employer/jobs')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)

  const save = (client: ApiClient, user: User, job: Job, changes: object = {}) =>
    client
      .put(`/employer/jobs/${job.id}`)
      .json({
        title: job.title,
        description: job.description,
        location: job.location ?? undefined,
        remotePolicy: job.remotePolicy,
        employmentType: job.employmentType,
        seniority: job.seniority,
        ...changes,
      })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)

  const GAP = 'You work with us on our platform. Salary: [salary range], start: [start date].'

  test('publishing and putting back up are refused, and name the gaps', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    for (const [status, action] of [
      ['draft', 'publish'],
      ['closed', 'reopen'],
      ['expired', 'reopen'],
    ] as const) {
      const job = await createJob(company, { status, description: GAP })
      const response = await act(client, owner, job, action)
      response.assertStatus(302)
      assert.include(
        String(response.flashMessage('error')),
        'This advert still has gaps: [salary range], [start date].'
      )
      assert.isUndefined(response.flashMessage('success'))
      await job.refresh()
      assert.equal(job.status, status)
    }
    assert.lengthOf(await AuditLog.query().where('company_id', company.id), 0)
  })

  test('a gap in the title, the location or a question counts too', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const jobs = [
      await createJob(company, { status: 'draft', title: 'Developer in [city]' }),
      await createJob(company, { status: 'draft', location: '[location]' }),
      await createJob(company, { status: 'draft' }),
    ]
    await ScreeningQuestion.create({
      jobId: jobs[2].id,
      position: 0,
      prompt: 'Can you start on [start date]?',
      kind: 'yes_no',
      required: true,
    })
    for (const job of jobs) {
      await act(client, owner, job, 'publish')
      await job.refresh()
      assert.equal(job.status, 'draft')
    }
  })

  test('filled in, it is published', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company, { status: 'draft', description: GAP })
    await save(client, owner, job, { description: 'You work with us. Salary: 50k, start: May.' })
    await act(client, owner, job, 'publish')
    await job.refresh()
    assert.equal(job.status, 'published')
  })

  test('other brackets do not get in the way', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company, {
      status: 'draft',
      title: 'Developer [m/f/d] [remote]',
      description:
        'See [our site](https://example.com), [benefits](https://example.com/b) and [1].',
    })
    await act(client, owner, job, 'publish')
    await job.refresh()
    assert.equal(job.status, 'published')
  })

  test('a copy keeps its gaps and is not published either', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company, { status: 'published', description: GAP })
    await act(client, owner, job, 'duplicate')
    const copy = await Job.query()
      .where('company_id', company.id)
      .whereNot('id', job.id)
      .firstOrFail()
    await act(client, owner, copy, 'publish')
    await copy.refresh()
    assert.equal(copy.status, 'draft')
  })

  test('an edit cannot bring a gap into an advert people can read', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    for (const status of ['published', 'closed', 'expired'] as const) {
      const job = await createJob(company, { status })
      const { description } = job
      const response = await save(client, owner, job, { description: GAP })
      assert.include(String(response.flashMessage('error')), '[salary range], [start date]')
      await job.refresh()
      assert.equal(job.description, description)
    }
  })

  test('an advert that was published with one goes on working', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company, { status: 'published', description: GAP })
    const page = await client.get(job.path)
    page.assertStatus(200)

    await save(client, owner, job, { title: 'A better title' })
    await job.refresh()
    assert.equal(job.title, 'A better title')
    assert.equal(job.status, 'published')

    await act(client, owner, job, 'close')
    await job.refresh()
    assert.equal(job.status, 'closed')
  })
})
