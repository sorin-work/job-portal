import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getActiveTestOrFail, test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import vine from '@vinejs/vine'
import mail from '@adonisjs/mail/services/main'
import testUtils from '@adonisjs/core/services/test_utils'
import env from '#start/env'
import db from '@adonisjs/lucid/services/db'
import AuditLog from '#models/audit_log'
import Company from '#models/company'
import CompanyLlmConnection from '#models/company_llm_connection'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import InterviewMessage from '#models/interview_message'
import LlmAssignment from '#models/llm_assignment'
import LlmCall from '#models/llm_call'
import LlmConnection from '#models/llm_connection'
import type User from '#models/user'
import LlmBudgetNotification from '#mails/llm_budget_notification'
import { INTERVIEW_TERMS, TERMS_WITH_OWN_MODEL } from '#domain/interview'
import { DOLLAR, monthOf, monthRange, pricesFrom } from '#domain/llm_usage'
import { deleteAccount } from '#services/account_deletion'
import { findForCandidate, invite, inviteOnApplying, takeTurn } from '#services/interview_service'
import { scoreNow } from '#services/scorecard_service'
import { budgetOf, setBudget } from '#services/llm/budget'
import { deleteOldCalls } from '#services/llm/calls'
import { decryptKey, encryptKey } from '#services/llm/keys'
import {
  LlmBudgetReached,
  LlmFailed,
  LlmUnavailable,
  completeJson,
  completeText,
  llmAvailable,
  llmBlock,
} from '#services/llm/index'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
  fakeLlm,
  scoreFinishedInterviews,
} from '#tests/helpers'

const KEY = 'sk-company-secret-key-9876'
const hello = {
  purpose: 'drafting' as const,
  system: 'Be brief.',
  messages: [{ role: 'user' as const, content: 'SECRET PROMPT' }],
}

/** A model server on this machine: the queued bodies, then the last one again. */
async function modelServer(...bodies: Array<{ status?: number; body: unknown }>) {
  const seen: string[] = []
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    seen.push(Buffer.concat(chunks).toString())
    const next = bodies.length > 1 ? bodies.shift()! : bodies[0]
    response.writeHead(next.status ?? 200, { 'content-type': 'application/json' })
    response.end(JSON.stringify(next.body))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  getActiveTestOrFail().cleanup(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  return { seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
}

const answer = (content: string, usage?: object, finish = 'stop') => ({
  body: { choices: [{ message: { content }, finish_reason: finish }], usage },
})

async function siteModel(baseUrl: string, dollars?: [number, number]) {
  const connection = await LlmConnection.create({
    name: 'Hosted',
    kind: 'openai_compatible',
    baseUrl,
    model: 'site-model',
    apiKey: null,
    timeoutSeconds: 5,
    thinkingTokens: 0,
    enabled: true,
    ...pricesFrom({ inputPrice: dollars?.[0], outputPrice: dollars?.[1] }),
  })
  await LlmAssignment.create({ purpose: 'default', connectionId: connection.id })
  return connection
}

const ownModel = (company: Company, overrides: Partial<CompanyLlmConnection> = {}) =>
  CompanyLlmConnection.create({
    companyId: company.id,
    kind: 'openai_compatible',
    baseUrl: 'https://models.example.com/v1',
    model: 'own-model',
    apiKey: encryptKey(KEY),
    timeoutSeconds: 5,
    thinkingTokens: 0,
    inputPrice: null,
    outputPrice: null,
    ...overrides,
  })

/** As if the company had spent this much, in dollars. */
const spend = (company: Company | null, dollars: number, overrides: Partial<LlmCall> = {}) =>
  LlmCall.create({
    purpose: 'scoring',
    companyId: company?.id ?? null,
    ownConnection: false,
    connectionId: null,
    connectionName: 'Hosted',
    model: 'site-model',
    inputTokens: 1000,
    outputTokens: 100,
    durationMs: 1000,
    outcome: 'answered',
    cost: dollars * DOLLAR,
    ...overrides,
  })

const usedUp = async (company: Company) => {
  await setBudget(company.id, 10 * DOLLAR)
  await spend(company, 10)
}

/**
 * Tests of things that happen at the same time cannot run in a transaction,
 * and the calls they made are still there. Here the counts have to start at
 * nothing; the transaction puts them back.
 */
async function begin() {
  const rollback = await testUtils.db().withGlobalTransaction()
  await LlmCall.query().delete()
  return rollback
}

const errorOf = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error) => error
  )

test.group('AI usage: counting calls', (group) => {
  group.each.setup(begin)
  group.each.teardown(() => mail.restore())

  test('a call is counted with its cost, and with nothing of what was said', async ({ assert }) => {
    const { company } = await createCompany()
    const server = await modelServer(
      answer('SECRET ANSWER', { prompt_tokens: 1200, completion_tokens: 300 })
    )
    const connection = await siteModel(server.url, [0.15, 0.6])
    await completeText(hello, { companyId: company.id })

    const call = await LlmCall.firstOrFail()
    assert.equal(call.purpose, 'drafting')
    assert.equal(call.companyId, company.id)
    assert.equal(call.connectionId, connection.id)
    assert.equal(call.connectionName, 'Hosted')
    assert.equal(call.model, 'site-model')
    assert.equal(call.inputTokens, 1200)
    assert.equal(call.outputTokens, 300)
    assert.equal(call.outcome, 'answered')
    assert.equal(call.cost, 360_000)
    assert.isFalse(call.ownConnection)
    assert.isAtLeast(call.durationMs, 0)
    const row = JSON.stringify(await db.from('llm_calls').first())
    assert.notInclude(row, 'SECRET')

    // A new price is for what comes, not for what was.
    await connection.merge(pricesFrom({ inputPrice: 100, outputPrice: 100 })).save()
    await call.refresh()
    assert.equal(call.cost, 360_000)
  })

  test('no counts are unknown, not zero, and so is nonsense', async ({ assert }) => {
    const { company } = await createCompany()
    const server = await modelServer(
      answer('Hi'),
      answer('Hi', { prompt_tokens: -5, completion_tokens: 1.5 })
    )
    await siteModel(server.url, [1, 1])
    await completeText(hello, { companyId: company.id })
    await completeText(hello, { companyId: company.id })
    for (const call of await LlmCall.all()) {
      assert.isNull(call.inputTokens)
      assert.isNull(call.outputTokens)
      assert.isNull(call.cost)
    }
  })

  test('every try is counted, also those that fail', async ({ assert }) => {
    const server = await modelServer(
      { status: 500, body: { error: 'down' } },
      answer('', { prompt_tokens: 10, completion_tokens: 4000 }, 'length')
    )
    await siteModel(server.url, [1, 1])
    const error = await errorOf(completeText(hello))
    assert.equal(error.reason, 'token_limit')
    const calls = await LlmCall.query().orderBy('id')
    assert.deepEqual(
      calls.map(({ outcome, outputTokens, cost }) => ({ outcome, outputTokens, cost })),
      [
        { outcome: 'unreachable', outputTokens: null, cost: null },
        // Thought until the limit: no answer, but it has to be paid.
        { outcome: 'token_limit', outputTokens: 4000, cost: 4_010_000 },
      ]
    )
    assert.isNull(calls[0].companyId)
  })

  test('prices of the model from the environment', async ({ assert, cleanup }) => {
    const server = await modelServer(answer('Hi', { prompt_tokens: 10, completion_tokens: 10 }))
    env.set('LLM_MODEL', 'env-model')
    env.set('LLM_BASE_URL', server.url)
    env.set('LLM_INPUT_PRICE', 2)
    env.set('LLM_OUTPUT_PRICE', 3)
    cleanup(() => {
      for (const name of ['LLM_MODEL', 'LLM_BASE_URL'] as const) env.set(name, '')
      for (const name of ['LLM_INPUT_PRICE', 'LLM_OUTPUT_PRICE'] as const) {
        env.set(name, undefined as any)
      }
    })
    await completeText(hello)
    const call = await LlmCall.firstOrFail()
    assert.equal(call.cost, 50_000)
    assert.equal(call.connectionName, 'Environment')
    assert.isNull(call.connectionId)
  })

  test('counts go after thirteen months', async ({ assert }) => {
    const now = DateTime.utc(2026, 12, 22)
    await spend(null, 1, { createdAt: DateTime.utc(2025, 11, 1) })
    await spend(null, 1, { createdAt: DateTime.utc(2025, 10, 31) })
    assert.equal(await deleteOldCalls(now), 1)
    assert.lengthOf(await LlmCall.all(), 1)
  })
})

test.group('AI usage: budgets', (group) => {
  group.each.setup(begin)
  group.each.teardown(() => mail.restore())

  test('a budget of its own goes before the default, also when it is no limit', async ({
    assert,
  }) => {
    const { company } = await createCompany()
    const amount = async () => {
      const budget = await budgetOf(company.id)
      return [budget.amount, budget.isDefault]
    }
    assert.deepEqual(await amount(), [null, true])
    await setBudget(null, 5 * DOLLAR)
    await setBudget(null, 6 * DOLLAR)
    assert.deepEqual(await amount(), [6 * DOLLAR, true])
    await setBudget(company.id, null)
    assert.deepEqual(await amount(), [null, false])
    await setBudget(company.id, 7 * DOLLAR)
    assert.deepEqual(await amount(), [7 * DOLLAR, false])
  })

  test('only this month, this company and the models of the site count', async ({ assert }) => {
    const { company } = await createCompany()
    const { company: other } = await createCompany()
    await setBudget(null, 10 * DOLLAR)
    const { from } = monthRange(monthOf(new Date()))
    await spend(company, 100, { createdAt: DateTime.fromJSDate(from).minus({ second: 1 }) })
    await spend(company, 100, { ownConnection: true })
    await spend(other, 100)
    await spend(null, 100)
    await spend(company, 3, { createdAt: DateTime.fromJSDate(from) })
    const budget = await budgetOf(company.id)
    assert.equal(budget.spent, 3 * DOLLAR)
    assert.equal(budget.level, 'ok')
  })

  test('at the limit nothing new begins, and what is under way goes on', async ({ assert }) => {
    mail.fake()
    const { company } = await createCompany()
    await usedUp(company)
    const context = { companyId: company.id }
    const llm = fakeLlm().answer('drafting', 'One', 'Two').answer('cv_import', 'Three')

    const error = await errorOf(completeText(hello, context))
    assert.instanceOf(error, LlmBudgetReached)
    // For whoever only knows the older one.
    assert.instanceOf(error, LlmUnavailable)
    assert.lengthOf(llm.calls, 0)
    assert.equal(await llmBlock('drafting', context), 'budget')
    assert.isTrue(await llmAvailable('drafting', context))

    await completeText(hello, { ...context, underway: true })
    // Calls for no company have no budget, and other companies have their own.
    await completeText(hello)
    await completeText({ ...hello, purpose: 'cv_import' })
    const { company: other } = await createCompany()
    assert.isNull(await llmBlock('drafting', { companyId: other.id }))
  })

  test('a model that costs nothing is not stopped', async ({ assert }) => {
    mail.fake()
    const { company } = await createCompany()
    await usedUp(company)
    const server = await modelServer(answer('Hi'))
    await siteModel(server.url, [0, 0])
    await completeText(hello, { companyId: company.id })
    assert.lengthOf(server.seen, 1)
  })

  test('the correction of an answer is not held back in the middle', async ({ assert }) => {
    mail.fake()
    const { company } = await createCompany()
    await setBudget(company.id, DOLLAR)
    const usage = { prompt_tokens: 1_000_000, completion_tokens: 1 }
    const server = await modelServer(answer('no json', usage), answer('{"ok":true}', usage))
    await siteModel(server.url, [1, 1])
    const validator = vine.compile(vine.object({ ok: vine.boolean() }))
    const { data } = await completeJson({ ...hello, validator }, { companyId: company.id })
    assert.isTrue(data.ok)
    const budget = await budgetOf(company.id)
    assert.equal(budget.level, 'reached')
    assert.isAbove(budget.spent, 2 * DOLLAR)
  })

  test('owners get one email at 80 percent and one at the end', async ({ assert }) => {
    const { mails } = mail.fake()
    const { company, owner } = await createCompany()
    await addMember(company)
    await setBudget(company.id, 10 * DOLLAR)
    // Each call costs two dollars.
    const server = await modelServer(
      answer('Hi', { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 })
    )
    await siteModel(server.url, [1, 1])
    const ask = () => completeText(hello, { companyId: company.id, underway: true })
    const sent = () =>
      mails.queued((item) => item instanceof LlmBudgetNotification) as LlmBudgetNotification[]

    for (let i = 0; i < 3; i++) await ask()
    assert.lengthOf(sent(), 0)
    await ask()
    assert.lengthOf(sent(), 1)
    sent()[0].message.assertTo(owner.email)
    assert.include(sent()[0].subject, 'most of its AI budget')
    await ask()
    await ask()
    assert.lengthOf(sent(), 2)
    assert.include(sent()[1].subject, 'is used up')
    sent()[1].message.assertTextIncludes('$10.00')

    // A larger budget is a new one, with a warning of its own.
    await setBudget(company.id, 14 * DOLLAR)
    await ask()
    await ask()
    assert.lengthOf(sent(), 3)
  })

  test('calls that end together send one email', async ({ assert }) => {
    const { mails } = mail.fake()
    const { company } = await createCompany()
    await setBudget(company.id, DOLLAR)
    const server = await modelServer(answer('Hi', { prompt_tokens: 900_000, completion_tokens: 0 }))
    await siteModel(server.url, [1, 1])
    await Promise.all([1, 2, 3].map(() => completeText(hello, { companyId: company.id })))
    const all = mails.queued((item) => item instanceof LlmBudgetNotification)
    const subjects = all.map((item) => (item as LlmBudgetNotification).subject)
    assert.lengthOf(new Set(subjects), subjects.length)
    // All three began below the limit: this is the overshoot in the docs.
    const { spent } = await budgetOf(company.id)
    assert.equal(spent, 2.7 * DOLLAR)
    assert.equal(await llmBlock('drafting', { companyId: company.id }), 'budget')
  })
})

/** An advert with a guide and somebody who applied. */
async function applied() {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  const guide = {
    introduction: null,
    topics: ['One', 'Two', 'Three'].map((title) => ({ title, lookFor: null })),
    minutes: 30,
    maxQuestions: 9,
  }
  await InterviewGuide.create({ jobId: job.id, enabled: true, inviteEveryone: true, ...guide })
  const candidate = await createUser()
  const application = await createApplication(job, candidate, 'reviewing')
  return { company, owner, job, guide, candidate, application }
}

/** The same with an interview in which one question was answered. */
async function interviewed(status: 'active' | 'finished', terms = INTERVIEW_TERMS) {
  const set = await applied()
  const at = DateTime.now().minus({ minutes: 5 })
  const interview = await Interview.create({
    applicationId: set.application.id,
    invitedById: set.owner.id,
    status,
    endReason: status === 'finished' ? 'time' : null,
    guide: set.guide,
    termsVersion: terms,
    expiresAt: at.plus({ days: 1 }),
    consentedAt: at,
    startedAt: at,
    finishedAt: status === 'finished' ? at : null,
  })
  const turn = { interviewId: interview.id, topic: 0, followUp: false }
  await InterviewMessage.create({ ...turn, position: 0, role: 'interviewer', body: 'What?' })
  await InterviewMessage.create({
    ...turn,
    position: 1,
    role: 'candidate',
    body: 'I built the booking service with two colleagues.',
  })
  return { ...set, interview }
}

const SCORE = {
  quotes: ['I built the booking service with two colleagues.'],
  reason: 'Concrete.',
  score: 4,
}

test.group('AI usage: features at the limit', (group) => {
  group.each.setup(() => {
    mail.fake()
    return begin()
  })
  group.each.teardown(() => mail.restore())

  test('an invited candidate waits, and the invitation waits with them', async ({
    client,
    assert,
  }) => {
    fakeLlm()
    const { company, application, owner, candidate } = await applied()
    const { interview } = await invite(application, owner)
    await interview.merge({ expiresAt: DateTime.now().plus({ hours: 1 }) }).save()
    await usedUp(company)

    const page = await client.get(`/interviews/${interview.id}`).withInertia().loginAs(candidate)
    assert.equal((page.inertiaProps as any).interview.block, 'paused')
    assert.notInclude(JSON.stringify(page.inertiaProps), 'udget')
    await client
      .post(`/interviews/${interview.id}/start`)
      .json({ consent: true, terms: INTERVIEW_TERMS })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    await interview.refresh()
    assert.equal(interview.status, 'invited')
    const next = DateTime.fromJSDate(monthRange(monthOf(new Date())).to)
    assert.isAtLeast(interview.expiresAt.toMillis(), next.plus({ days: 13 }).toMillis())

    await setBudget(company.id, 100 * DOLLAR)
    await client
      .post(`/interviews/${interview.id}/start`)
      .json({ consent: true, terms: INTERVIEW_TERMS })
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    await interview.refresh()
    assert.equal(interview.status, 'active')
  })

  test('an invitation that has run out stays out', async ({ assert }) => {
    fakeLlm()
    const { company, application, owner, candidate } = await applied()
    const { interview } = await invite(application, owner)
    const past = DateTime.now().minus({ hours: 1 })
    await interview.merge({ expiresAt: past }).save()
    await usedUp(company)
    const found = await findForCandidate(candidate.id, interview.id)
    assert.equal(found.expiresAt.toMillis(), past.toMillis())
  })

  test('people who apply are still invited, for later', async ({ client, assert }) => {
    fakeLlm()
    const { company, application, owner } = await applied()
    await usedUp(company)
    const page = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    page.assertInertiaPropsContains({
      interviews: { offer: { available: true, paused: true, canInvite: true } },
    })
    assert.isTrue(await inviteOnApplying(application))
    const interview = await Interview.findByOrFail('applicationId', application.id)
    const next = DateTime.fromJSDate(monthRange(monthOf(new Date())).to)
    assert.isAtLeast(interview.expiresAt.toMillis(), next.plus({ days: 13 }).toMillis())
  })

  test('a running interview goes on and is counted for the company', async ({ assert }) => {
    const { company, candidate, interview } = await interviewed('active')
    await usedUp(company)
    const llm = fakeLlm().answer('interview', { vague: false, followUp: '', next: 'And then?' })
    await takeTurn(await findForCandidate(candidate.id, interview.id))
    assert.lengthOf(llm.calls, 1)
    const call = await LlmCall.query().where('purpose', 'interview').firstOrFail()
    assert.equal(call.companyId, company.id)
  })

  test('a trial run, drafts and scores say why they do not work', async ({ client, assert }) => {
    const llm = fakeLlm()
    const { company, owner, job, application } = await interviewed('finished')
    await usedUp(company)
    const post = (url: string, body: object) =>
      client
        .post(url)
        .header('accept', 'application/json')
        .json(body)
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)

    const draft = await post('/employer/jobs/draft', { notes: 'A backend developer in Lisbon.' })
    draft.assertStatus(503)
    assert.include(draft.body().message, 'AI budget')
    const trial = await post(`/employer/jobs/${job.id}/interview/trial`, { exchanges: [] })
    trial.assertStatus(503)
    assert.include(trial.body().error, 'AI budget')
    const score = await post(`/employer/applications/${application.id}/scorecard`, {})
    assert.include(String(score.flashMessage('error')), 'AI budget')
    const guide = await client
      .get(`/employer/jobs/${job.id}/interview`)
      .withInertia()
      .loginAs(owner)
    guide.assertInertiaPropsContains({ available: true, paused: true })
    const page = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    assert.include((page.inertiaProps as any).scorecard.paused, 'AI budget')
    assert.lengthOf(llm.calls, 0)
  })

  test('the scheduler passes over a company at its limit and scores the others', async ({
    assert,
  }) => {
    const stopped = await interviewed('finished')
    const other = await interviewed('finished')
    await usedUp(stopped.company)
    fakeLlm().answer('scoring', SCORE)
    assert.equal(await scoreFinishedInterviews(), 1)
    const cards = await db.from('interview_scorecards').select('interview_id', 'tries')
    assert.deepEqual(
      cards.map((card) => card.interview_id),
      [other.interview.id]
    )
  })

  test('a scorecard that has begun is finished', async ({ assert }) => {
    const { company, application, interview } = await interviewed('finished')
    const turn = { interviewId: interview.id, topic: 1, followUp: false }
    await InterviewMessage.create({ ...turn, position: 2, role: 'interviewer', body: 'Who?' })
    await InterviewMessage.create({
      ...turn,
      position: 3,
      role: 'candidate',
      body: 'I say what has to change and what is my taste.',
    })
    await setBudget(company.id, DOLLAR)
    const usage = { prompt_tokens: 1_000_000, completion_tokens: 0 }
    const server = await modelServer(answer(JSON.stringify(SCORE), usage))
    await siteModel(server.url, [1, 1])
    await scoreNow(application, null)
    const [job] = await drainJobs()
    assert.equal(job.result, 'scored')
    assert.lengthOf(server.seen, 2)
  })
})

test.group("AI usage: a company's own model", (group) => {
  group.each.setup(() => {
    mail.fake()
    return begin()
  })
  group.each.teardown(() => mail.restore())

  test('answers for its company only, outside of the budget', async ({ assert }) => {
    const { company } = await createCompany()
    const { company: other } = await createCompany()
    await ownModel(company, pricesFrom({ inputPrice: 1, outputPrice: 1 }))
    await usedUp(company)
    // The site has none: only this company can use the features.
    fakeLlm({ available: false }).answer('drafting', 'Hi')
    const result = await completeText(hello, { companyId: company.id })
    assert.equal(result.model, 'own-model')
    assert.isFalse(await llmAvailable('drafting', { companyId: other.id }))
    assert.isFalse(await llmAvailable('drafting'))

    const call = await LlmCall.query().where('own_connection', true).firstOrFail()
    assert.equal(call.companyId, company.id)
    assert.equal(call.cost, 15_000)
    assert.isNull(call.connectionId)
    const { spent } = await budgetOf(company.id)
    assert.equal(spent, 10 * DOLLAR)
  })

  test('does not read CVs', async ({ assert }) => {
    const { company } = await createCompany()
    await ownModel(company)
    fakeLlm({ available: false })
    assert.isFalse(await llmAvailable('cv_import', { companyId: company.id }))
  })

  test('gets no answers of people who were told of the site only', async ({ assert }) => {
    for (const [terms, model] of [
      [TERMS_WITH_OWN_MODEL - 1, 'fake-model'],
      [TERMS_WITH_OWN_MODEL, 'own-model'],
    ] as const) {
      const { company, candidate, interview } = await interviewed('active', terms)
      await ownModel(company)
      fakeLlm().answer('interview', { vague: false, followUp: '', next: 'And then?' })
      await takeTurn(await findForCandidate(candidate.id, interview.id))
      const call = await LlmCall.query().orderBy('id', 'desc').firstOrFail()
      assert.equal(call.model, model)

      const finished = await interviewed('finished', terms)
      await ownModel(finished.company)
      fakeLlm().answer('scoring', SCORE)
      await scoreNow(finished.application, null)
      const [job] = await drainJobs()
      assert.equal(job.kind, model === 'own-model' ? 'scoring_own' : 'scoring')
      assert.equal(job.result, 'scored')
      const scored = await LlmCall.query().orderBy('id', 'desc').firstOrFail()
      assert.equal(scored.model, model)
    }
  })

  test('that is broken stops neither the others nor falls back to the site', async ({ assert }) => {
    const broken = await interviewed('finished')
    await ownModel(broken.company)
    await interviewed('finished')
    await broken.interview.merge({ finishedAt: DateTime.now().minus({ days: 1 }) }).save()
    // The site's model has its turn first, and its own jobs do not wait for the other.
    fakeLlm().answer('scoring', SCORE, new LlmFailed('setup'))
    assert.equal(await scoreFinishedInterviews(), 1)
    const card = await db
      .from('interview_scorecards')
      .where('interview_id', broken.interview.id)
      .first()
    assert.include(card.problem, 'The AI model of this company')
    assert.isNull(card.topics)
  })

  test('at {$self} is never asked')
    .with(['http', 'https'])
    .run(async ({ assert }, scheme) => {
      const { company } = await createCompany()
      const server = await modelServer(answer('You should not see this'))
      // As if it had got past the form.
      await ownModel(company, { baseUrl: server.url.replace('http:', `${scheme}:`) })
      const error = await errorOf(completeText(hello, { companyId: company.id }))
      assert.instanceOf(error, LlmFailed)
      assert.equal(error.reason, 'setup')
      assert.notInclude(error.message, 'run this site')
      assert.lengthOf(server.seen, 0)
      const call = await LlmCall.firstOrFail()
      assert.equal(call.outcome, 'setup')
    })
})

const form = (overrides: Record<string, unknown> = {}) => ({
  kind: 'openai_compatible',
  baseUrl: 'https://models.example.com/v1',
  model: 'own-model',
  apiKey: KEY,
  timeoutSeconds: 60,
  thinkingTokens: 4000,
  inputPrice: 0.15,
  outputPrice: 0.6,
  ...overrides,
})

const save = (client: ApiClient, user: User, fields: object) =>
  client.put('/employer/usage/connection').json(fields).withCsrfToken().loginAs(user).redirects(0)

test.group('AI usage: the page of the owners', (group) => {
  group.each.setup(() => {
    mail.fake()
    return begin()
  })
  group.each.teardown(() => mail.restore())

  test('shows only the own company, by purpose', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const { company: other } = await createCompany()
    await setBudget(company.id, 10 * DOLLAR)
    await spend(company, 2)
    await spend(company, 1, { inputTokens: null, outputTokens: null, cost: null })
    await spend(company, 5, { ownConnection: true, purpose: 'drafting' })
    await spend(other, 77)
    const page = await client.get('/employer/usage').withInertia().loginAs(owner)
    page.assertInertiaPropsContains({
      budget: { amount: 10 * DOLLAR, spent: 2 * DOLLAR, level: 'ok' },
      usage: {
        site: [
          {
            label: 'Scoring interviews',
            calls: 2,
            failed: 0,
            inputTokens: 1000,
            outputTokens: 100,
            uncounted: 1,
            cost: 2 * DOLLAR,
            unknownCost: 1,
          },
        ],
        own: [{ label: 'Drafting adverts', cost: 5 * DOLLAR }],
      },
      connection: null,
    })
    const before = await client.get('/employer/usage?month=2025-01').withInertia().loginAs(owner)
    assert.deepEqual((before.inertiaProps as any).usage, { site: [], own: [] })
  })

  test('is closed to members, candidates and admins', async ({ client, assert }) => {
    const { company } = await createCompany()
    await ownModel(company)
    const member = await addMember(company)
    for (const user of [member, await createUser(), await createUser({ role: 'admin' })]) {
      // Without a company of the site's own an admin is asked to set one up.
      const status = user.isAdmin ? 302 : 403
      const page = await client.get('/employer/usage').loginAs(user).redirects(0)
      page.assertStatus(status)
      const responses = [
        await save(client, user, form({ model: 'stolen' })),
        await client
          .delete('/employer/usage/connection')
          .withCsrfToken()
          .loginAs(user)
          .redirects(0),
        await client
          .post('/employer/usage/connection/test')
          .withCsrfToken()
          .loginAs(user)
          .redirects(0),
      ]
      for (const response of responses) response.assertStatus(status)
    }
    const connection = await CompanyLlmConnection.findOrFail(company.id)
    assert.equal(connection.model, 'own-model')
  })

  test('saves a model, keeps its key secret and writes down who did it', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const saved = await save(client, owner, form())
    saved.assertStatus(302)
    const connection = await CompanyLlmConnection.findOrFail(company.id)
    assert.notInclude(connection.apiKey!, KEY)
    assert.equal(decryptKey(connection), KEY)
    assert.equal(connection.inputPrice, 150_000)

    const page = await client.get('/employer/usage').withInertia().loginAs(owner)
    page.assertInertiaPropsContains({
      connection: { model: 'own-model', hasKey: true, keyHint: '9876', inputPrice: 0.15 },
    })
    const props = JSON.stringify(page.inertiaProps)
    assert.notInclude(props, KEY)
    assert.notInclude(props, connection.apiKey!)

    await save(client, owner, form({ apiKey: '', model: 'newer' }))
    await client.delete('/employer/usage/connection').withCsrfToken().loginAs(owner)
    assert.isNull(await CompanyLlmConnection.find(company.id))
    const log = await AuditLog.query().where('company_id', company.id).orderBy('id')
    assert.deepEqual(
      log.map(({ action, actorId, meta }) => [action, actorId, meta.model, meta.key ?? null]),
      [
        ['company.llm_save', owner.id, 'own-model', 'new'],
        ['company.llm_save', owner.id, 'newer', 'kept'],
        ['company.llm_remove', owner.id, 'newer', null],
      ]
    )
    assert.notInclude(JSON.stringify(log), KEY)
  })

  test('{$self} is refused, and the key does not get into the session')
    .with([
      'http://models.example.com/v1',
      'https://localhost/v1',
      'https://127.0.0.1/v1',
      'https://169.254.169.254/v1',
      'https://[::ffff:10.0.0.1]/v1',
      'https://db/v1',
    ])
    .run(async ({ client, assert }, baseUrl) => {
      const { company, owner } = await createCompany()
      const response = await save(client, owner, form({ baseUrl }))
      const flashed = JSON.stringify(response.flashMessages())
      assert.include(flashed, 'baseUrl')
      assert.notInclude(flashed, KEY)
      assert.isNull(await CompanyLlmConnection.find(company.id))
    })

  test('a saved key does not move to another server', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await save(client, owner, form())
    await save(client, owner, form({ baseUrl: 'https://evil.example.net/v1', apiKey: '' }))
    const connection = await CompanyLlmConnection.findOrFail(company.id)
    assert.equal(connection.baseUrl, 'https://models.example.com/v1')
    await save(
      client,
      owner,
      form({ baseUrl: 'https://evil.example.net/v1', apiKey: '', removeKey: true })
    )
    await connection.refresh()
    assert.equal(connection.baseUrl, 'https://evil.example.net/v1')
    assert.isNull(connection.apiKey)
  })

  test('one price without the other, or a long wait, is refused', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    for (const fields of [{ outputPrice: '' }, { inputPrice: -1 }, { timeoutSeconds: 300 }]) {
      await save(client, owner, form(fields))
      assert.isNull(await CompanyLlmConnection.find(company.id))
    }
    await save(client, owner, form({ inputPrice: '', outputPrice: '' }))
    const connection = await CompanyLlmConnection.findOrFail(company.id)
    assert.isNull(connection.inputPrice)
  })

  test('"Say hello" asks the own model and tells what came back', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await ownModel(company)
    fakeLlm({ available: false }).answer(
      'default',
      'Hello!',
      new LlmFailed('setup', { detail: 'HTTP 401: Wrong key' })
    )
    const hi = () =>
      client.post('/employer/usage/connection/test').withCsrfToken().loginAs(owner).redirects(0)
    const good = await hi()
    assert.include(String(good.flashMessage('success')), 'Hello!')
    const bad = await hi()
    assert.include(String(bad.flashMessage('error')), 'Wrong key')
    const calls = await LlmCall.query().where('company_id', company.id)
    assert.lengthOf(calls, 2)
    assert.isTrue(calls.every((call) => call.ownConnection))
  })

  test('a suspended company can only take its key back', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await ownModel(company)
    await company.merge({ suspendedAt: DateTime.now(), suspendedReason: 'Test' }).save()
    const changed = await save(client, owner, form({ model: 'newer' }))
    changed.assertStatus(403)
    await client.delete('/employer/usage/connection').withCsrfToken().loginAs(owner)
    assert.isNull(await CompanyLlmConnection.find(company.id))
  })

  test('the key goes when the last person of a company does', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await ownModel(company)
    const member = await addMember(company)
    await deleteAccount(member)
    assert.isNotNull(await CompanyLlmConnection.find(company.id))
    await deleteAccount(owner)
    assert.isNull(await CompanyLlmConnection.find(company.id))

    const second = await createCompany()
    await ownModel(second.company)
    await client.post('/employer/company/leave').withCsrfToken().loginAs(second.owner)
    assert.isNull(await CompanyLlmConnection.find(second.company.id))
  })
})

test.group('AI usage: the page of the admins', (group) => {
  group.each.setup(() => {
    mail.fake()
    return begin()
  })
  group.each.teardown(() => mail.restore())

  test('admins only', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    for (const user of [owner, await createUser()]) {
      const page = await client.get('/admin/usage').loginAs(user)
      page.assertStatus(404)
      for (const url of ['/admin/usage/budget', `/admin/usage/companies/${company.id}/budget`]) {
        const response = await client
          .put(url)
          .json({ mode: 'none' })
          .withCsrfToken()
          .loginAs(user)
          .redirects(0)
        response.assertStatus(404)
      }
    }
    assert.lengthOf(await db.from('llm_budgets'), 0)
  })

  test('shows costs by purpose, model and company, and those of nobody', async ({
    client,
    assert,
  }) => {
    const admin = await createUser({ role: 'admin' })
    const { company } = await createCompany({ name: 'Harbour' })
    const quiet = await createCompany({ name: 'Quiet Ltd' })
    await setBudget(null, 4 * DOLLAR)
    await spend(company, 3)
    await spend(company, 1, { model: 'other-model' })
    await spend(company, 9, { ownConnection: true })
    await spend(null, 2, { purpose: 'cv_import' })
    const page = await client.get('/admin/usage').withInertia().loginAs(admin)
    page.assertInertiaPropsContains({
      defaultBudget: 4 * DOLLAR,
      purposes: [
        { label: 'Reading CVs', cost: 2 * DOLLAR },
        { label: 'Scoring interviews', cost: 4 * DOLLAR },
      ],
      connections: [
        { label: 'Hosted (other-model)', cost: DOLLAR },
        { label: 'Hosted (site-model)', cost: 5 * DOLLAR },
      ],
      companies: [{ name: 'Harbour', calls: 2, ownCalls: 1, cost: 4 * DOLLAR, level: 'reached' }],
      withoutCompany: { calls: 1, cost: 2 * DOLLAR },
    })
    const search = await client.get('/admin/usage?q=quiet').withInertia().loginAs(admin)
    const { companies } = search.inertiaProps as any
    assert.deepEqual(
      companies.map((item: { id: number }) => item.id),
      [quiet.company.id]
    )
  })

  test('sets budgets, writes them down and warns at once when they are used up', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const admin = await createUser({ role: 'admin' })
    const { company } = await createCompany()
    await spend(company, 5)
    const put = (url: string, body: object) =>
      client.put(url).json(body).withCsrfToken().loginAs(admin).redirects(0)
    const own = `/admin/usage/companies/${company.id}/budget`

    await put('/admin/usage/budget', { mode: 'amount', dollars: 19.99 })
    let budget = await budgetOf(company.id)
    assert.equal(budget.amount, 19_990_000_000)
    await put(own, { mode: 'amount', dollars: 5 })
    budget = await budgetOf(company.id)
    assert.equal(budget.level, 'reached')
    assert.lengthOf(
      mails.queued((item) => item instanceof LlmBudgetNotification),
      1
    )
    for (const bad of [{ mode: 'amount' }, { mode: 'amount', dollars: -1 }, { mode: 'all' }]) {
      await put(own, bad)
    }
    budget = await budgetOf(company.id)
    assert.equal(budget.amount, 5 * DOLLAR)
    await put(own, { mode: 'default' })
    budget = await budgetOf(company.id)
    assert.isTrue(budget.isDefault)

    const log = await AuditLog.query().where('action', 'admin.llm_budget').orderBy('id')
    assert.deepEqual(
      log.map(({ companyId, meta }) => [companyId, meta.before, meta.now]),
      [
        [null, 'no limit', '$19.99'],
        [company.id, '$19.99', '$5.00'],
        [company.id, '$5.00', '$19.99'],
      ]
    )
  })

  test('prices are saved with a model', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    await client
      .post('/admin/llm/connections')
      .json({ ...form(), name: 'Hosted', enabled: true })
      .withCsrfToken()
      .loginAs(admin)
    const connection = await LlmConnection.firstOrFail()
    assert.equal(connection.inputPrice, 150_000)
    assert.equal(connection.outputPrice, 600_000)
    const page = await client.get('/admin/llm').withInertia().loginAs(admin)
    page.assertInertiaPropsContains({ connections: [{ inputPrice: 0.15, outputPrice: 0.6 }] })
  })
})
