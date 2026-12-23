import type { ApiResponse } from '@japa/api-client'
import { getActiveTestOrFail, test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type Application from '#models/application'
import AuditLog from '#models/audit_log'
import type Company from '#models/company'
import Interview from '#models/interview'
import type Job from '#models/job'
import type User from '#models/user'
import Webhook from '#models/webhook'
import WebhookDelivery from '#models/webhook_delivery'
import WebhookOffNotification from '#mails/webhook_off_notification'
import { CHAT_EVENT_KEYS, type ChatEvent } from '#domain/chat'
import { WEBHOOK_RETRIES } from '#domain/public_api'
import { deleteAccount } from '#services/account_deletion'
import { openAddress, sealAddress } from '#services/chat_service'
import { tellCompany } from '#services/company_news'
import { change } from '#services/interview_service'
import { SafeFetchError, createSafeFetch, type SafeRequest } from '#services/safe_fetch'
import { sendTest, setWebhookFetch, switchOff, tidyWebhooks } from '#services/webhook_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
  removeCommitted,
} from '#tests/helpers'

const SECRET = 'SECRETSECRETSECRETSECRWXYZ'
const SLACK = `https://hooks.slack.com/services/T00000000/B00000000/${SECRET}`
const TEAMS = `https://0a1b.4d.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/77/triggers/manual/paths/invoke?sig=${SECRET}`

type Answer = number | SafeFetchError | { status: number; text?: string; retryAfter?: string }

/** Stands for Slack and for Teams. Nothing in here ever talks to them. */
function standIn(...answers: Answer[]) {
  const posted: Array<{ url: string; headers: Record<string, string>; body: any; raw: string }> = []
  setWebhookFetch(async (url: string, { headers, body }: SafeRequest) => {
    posted.push({
      url,
      headers: headers!,
      body: JSON.parse(body!),
      raw: body!.replaceAll('\u2060', ''),
    })
    const answer = answers.length > 1 ? answers.shift()! : (answers[0] ?? 200)
    if (answer instanceof SafeFetchError) throw answer
    const {
      status,
      text = 'ok',
      retryAfter,
    } = typeof answer === 'number' ? { status: answer } : answer
    return {
      status,
      headers: new Headers(retryAfter ? { 'retry-after': retryAfter } : {}),
      text,
    }
  })
  getActiveTestOrFail().cleanup(() => setWebhookFetch(null))
  return posted
}

const connect = (
  company: Company,
  {
    job,
    url = SLACK,
    events = CHAT_EVENT_KEYS,
  }: { job?: Job; url?: string; events?: ChatEvent[] } = {}
) =>
  Webhook.create({
    companyId: company.id,
    jobId: job?.id ?? null,
    service: url === TEAMS ? 'teams' : 'slack',
    events,
    ...sealAddress(url),
  })

async function apply(job: Job, fullName = 'Quinn Quill') {
  const application = await createApplication(job, await createUser({ fullName }))
  await application.merge({ fetchable: true }).save()
  await tell(application)
  return application
}
const tell = (application: Application) =>
  db.transaction((trx) => tellCompany({ what: 'application_received' }, application.id, trx))

const inMinutes = (minutes: number) => DateTime.now().plus({ minutes, seconds: 5 })
/** A little ahead, because the clock of a virtual machine can go back by a moment. */
async function work(minutes = 0) {
  const results = await drainJobs(inMinutes(minutes))
  return results
    .filter(({ kind }) => kind === 'webhook')
    .map(({ state, result }) => result ?? state)
}
/** The minute between two messages is over. */
const pass = () => db.from('webhooks').update({ grouped_until: null })

const rowsOf = async (chat: Webhook, ...columns: Array<keyof WebhookDelivery>) => {
  const rows = await WebhookDelivery.query().where('webhook_id', chat.id).orderBy('id')
  return rows.map((row) => columns.map((column) => row[column]))
}

async function assertStatus(request: PromiseLike<ApiResponse>, status: number) {
  const response = await request
  response.assertStatus(status)
}

let mails: ReturnType<typeof mail.fake>['mails']
const begin = async () => {
  const rollback = await testUtils.db().withGlobalTransaction()
  ;({ mails } = mail.fake())
  return async () => {
    mail.restore()
    await rollback()
  }
}

test.group('Chat: what is posted', (group) => {
  group.each.setup(begin)

  test('a new application from the form: name, stage, advert and link, and nothing else', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await createJob(company, { title: 'Baker' })
    const posted = standIn()
    await connect(company)
    const candidate = await createUser({ fullName: 'Quinn Quill', email: 'quinn@example.com' })
    await client
      .post(`/jobs/${job.id}/apply`)
      .loginAs(candidate)
      .withCsrfToken()
      .field('phone', '+49 30 1234567')
      .field('coverLetter', 'I bake very well.')
      .file('cv', 'tests/fixtures/cv.pdf')
      .redirects(0)
    const { id } = await db.from('applications').where('job_id', job.id).firstOrFail()
    await work()
    assert.lengthOf(posted, 1)
    const [{ url, body, raw, headers }] = posted
    assert.equal(url, SLACK)
    assert.equal(body.text, 'New application: Quinn Quill, Baker')
    for (const part of ['Quinn Quill', 'New', 'Baker', `/employer/applications/${id}`]) {
      assert.include(raw, part)
    }
    for (const part of ['quinn@', '1234567', 'bake very', 'cv', 'score', '.pdf']) {
      assert.notInclude(raw, part)
    }
    // Only programs check who it is from.
    assert.sameMembers(Object.keys(headers), ['content-type', 'user-agent'])
  })

  test('a finished interview, and not one that broke off', async ({ assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company, { title: 'Baker' })
    const posted = standIn({ status: 202, text: '' })
    const chat = await connect(company, { url: TEAMS })
    const application = await createApplication(job, await createUser(), 'interview')
    await application.merge({ fetchable: true }).save()
    for (const event of ['unfinished', 'person'] as const) {
      await db.transaction((trx) => tellCompany({ what: 'interview', event }, application.id, trx))
    }
    assert.lengthOf(await rowsOf(chat, 'id'), 0)
    await db.transaction((trx) =>
      tellCompany({ what: 'interview', event: 'finished' }, application.id, trx)
    )
    assert.deepEqual(await work(), ['sent'])
    assert.equal(posted[0].url, TEAMS)
    assert.equal(posted[0].body.type, 'message')
    assert.include(posted[0].raw, 'A written interview is finished')
    assert.include(posted[0].raw, ' · Interview · Baker')
  })

  test('an interview nobody came back to is over, but not finished', async ({ assert }) => {
    const { company } = await createCompany()
    const chat = await connect(company)
    const application = await createApplication(await createJob(company))
    await application.merge({ fetchable: true }).save()
    const interview = await Interview.create({
      applicationId: application.id,
      status: 'active',
      expiresAt: DateTime.now().minus({ minutes: 1 }),
      termsVersion: 1,
    })
    await change(interview.id, () => {})
    await interview.refresh()
    assert.equal(interview.endReason, 'abandoned')
    assert.lengthOf(await rowsOf(chat, 'id'), 0)
  })

  test('the channel of the advert wins, also while it is off', async ({ assert }) => {
    const { company } = await createCompany()
    const { company: stranger } = await createCompany()
    const [baker, cook] = [await createJob(company), await createJob(company)]
    const [general, own] = [await connect(company), await connect(company, { job: baker })]
    const foreign = await connect(stranger)
    await apply(baker)
    await apply(cook)
    assert.lengthOf(await rowsOf(own, 'id'), 1)
    assert.lengthOf(await rowsOf(general, 'id'), 1)
    await switchOff(own)
    await apply(baker)
    await own.merge({ offAt: null, offReason: null, events: ['interview.finished'] }).save()
    await apply(baker)
    assert.lengthOf(await rowsOf(own, 'id'), 1)
    assert.lengthOf(await rowsOf(general, 'id'), 1)
    assert.lengthOf(await rowsOf(foreign, 'id'), 0)
  })

  test('nobody is told about who deleted their account in the meantime', async ({ assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const posted = standIn()
    const chat = await connect(company)
    const candidate = await createUser({ fullName: 'Gone Gary' })
    const application = await createApplication(job, candidate)
    await application.merge({ fetchable: true }).save()
    await tell(application)
    await deleteAccount(candidate)
    await work()
    assert.lengthOf(posted, 0)
    assert.deepEqual(await rowsOf(chat, 'state', 'error'), [['failed', 'no_person']])

    // Together with somebody who is still there, and at once: nothing was posted.
    const other = await createUser({ fullName: 'Also Gone' })
    const second = await createApplication(job, other)
    await second.merge({ fetchable: true }).save()
    await tell(second)
    await apply(job, 'Still Here')
    await deleteAccount(other)
    await work()
    assert.lengthOf(posted, 1)
    assert.include(posted[0].raw, 'Still Here')
    assert.notInclude(posted[0].raw, 'Gone')
    assert.notInclude(posted[0].raw, 'Deleted')
  })

  test('nothing about applications whose form did not say so', async ({ assert }) => {
    const { company } = await createCompany()
    const chat = await connect(company)
    await tell(await createApplication(await createJob(company)))
    assert.lengthOf(await rowsOf(chat, 'id'), 0)
  })

  test('nothing for a suspended company, before and after it is stored', async ({ assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const posted = standIn()
    const chat = await connect(company)
    await apply(job)
    await company.merge({ suspendedAt: DateTime.now() }).save()
    await apply(job)
    await work()
    assert.lengthOf(posted, 0)
    assert.deepEqual(await rowsOf(chat, 'error'), [['suspended']])
  })
})

test.group('Chat: sending', (group) => {
  group.each.setup(begin)

  test('many applications in a minute are two messages', async ({ assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const posted = standIn()
    const chat = await connect(company)
    await apply(job, 'First Fay')
    await work()
    for (let n = 0; n < 30; n++) await apply(job, `Later Lou ${n}`)
    assert.sameMembers([...new Set(await work())], ['retry'])
    assert.lengthOf(posted, 1)
    assert.deepInclude(await rowsOf(chat, 'state', 'error', 'attempts'), ['waiting', 'grouped', 0])

    await pass()
    const results = await work(1)
    assert.lengthOf(posted, 2)
    assert.include(posted[1].raw, '30 new applications')
    assert.include(posted[1].raw, 'and 20 more')
    assert.include(posted[1].raw, `/employer/jobs/${job.id}/applicants`)
    assert.notInclude(posted[1].raw, 'First Fay')
    assert.lengthOf(
      results.filter((result) => result === 'sent'),
      1
    )
    assert.lengthOf(
      results.filter((result) => result === 'gone'),
      29
    )
    const states = await rowsOf(chat, 'state', 'attempts', 'error')
    assert.lengthOf(states, 31)
    for (const state of states) assert.deepEqual(state, ['delivered', 1, null])
  })

  test('what failed goes along with the next message', async ({ assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const posted = standIn(500, 200)
    const chat = await connect(company)
    await apply(job, 'First Fay')
    await work()
    await pass()
    await apply(job, 'Second Sam')
    await work()
    assert.lengthOf(posted, 2)
    assert.include(posted[1].raw, 'First Fay')
    assert.include(posted[1].raw, 'Second Sam')
    assert.deepEqual(await rowsOf(chat, 'state', 'attempts'), [
      ['delivered', 2],
      ['delivered', 1],
    ])
    await pass()
    assert.deepEqual(await work(2), ['gone'])
    assert.lengthOf(posted, 2)
    await chat.refresh()
    assert.isNull(chat.failingSince)
  })

  test('Retry-After is kept, by tests too, and by the last try', async ({ assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const posted = standIn({ status: 429, retryAfter: '7200' }, 200)
    const chat = await connect(company)
    await apply(job)
    await work()
    await chat.refresh()
    const wait = chat.heldUntil!.diffNow('minutes').minutes
    assert.approximately(wait, 120, 2)
    await pass()
    await work(1)
    await sendTest(chat)
    await work(1)
    assert.lengthOf(posted, 1)
    assert.deepEqual(await rowsOf(chat, 'state', 'error'), [
      ['waiting', 'held'],
      ['failed', 'held'],
    ])
    for (const minutes of WEBHOOK_RETRIES) await work(minutes)
    assert.lengthOf(posted, 1)
    assert.deepEqual(await rowsOf(chat, 'state', 'error'), [
      ['failed', 'held'],
      ['failed', 'held'],
    ])
    // Then it goes on.
    await db.from('webhooks').update({ held_until: new Date(Date.now() - 1000) })
    await apply(job, 'Next Nina')
    await work()
    assert.lengthOf(posted, 2)
  })

  test('programs that ask us to wait are left alone as well', async ({ assert }) => {
    const { company } = await createCompany()
    const { makeSecret, recordApplicationEvent } = await import('#services/webhook_service')
    const webhook = await Webhook.create({
      companyId: company.id,
      url: 'https://hr.example.com/hook',
      events: ['application.received'],
      secret: makeSecret().sealed,
    })
    standIn({ status: 503, retryAfter: '600' })
    const { id } = await createApplication(await createJob(company))
    await db.transaction((trx) => recordApplicationEvent('application.received', id, trx))
    await work()
    await webhook.refresh()
    assert.approximately(webhook.heldUntil!.diffNow('minutes').minutes, 10, 1)
  })

  test('an address that Slack does not know any more is switched off at once', async ({
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const member = await addMember(company)
    const job = await createJob(company)
    const posted = standIn({ status: 404, text: 'no_service' })
    const chat = await connect(company)
    await apply(job, 'First Fay')
    await apply(job, 'Second Sam')
    await work()
    await chat.refresh()
    assert.equal(chat.offReason, 'gone')
    assert.deepEqual(await rowsOf(chat, 'state', 'responseStatus'), [
      ['failed', 404],
      ['failed', 404],
    ])
    mails.assertQueuedCount(WebhookOffNotification, 1)
    mails.assertQueued(
      WebhookOffNotification,
      ({ message }) => message.hasTo(owner.email) && !message.hasTo(member.email)
    )
    const message = await WebhookOffNotification.fromQueue({ webhookId: chat.id })
    await message!.buildWithContents()
    const written = JSON.stringify(message!.message.toObject().message)
    assert.include(written, 'Messages to Slack were switched off')
    assert.include(written, `/employer/chat/${chat.id}`)
    assert.include(written, 'does not work any more')
    assert.notInclude(written, 'WXYZ')
    await apply(job)
    await work(5000)
    assert.lengthOf(posted, 1)
  })

  test('what the old address answers does not count for a new one', async ({ assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const chat = await connect(company)
    const urls: string[] = []
    // An owner enters a new one while the old one is still answering.
    setWebhookFetch(async (url: string) => {
      urls.push(url)
      if (urls.length > 1) return { status: 200, headers: new Headers(), text: 'ok' }
      await chat.merge({ service: 'teams', ...sealAddress(TEAMS), groupedUntil: null }).save()
      return { status: 429, headers: new Headers({ 'retry-after': '3600' }), text: 'no_service' }
    })
    getActiveTestOrFail().cleanup(() => setWebhookFetch(null))
    await apply(job)
    assert.deepEqual(await work(), ['retry'])
    await chat.refresh()
    assert.isNull(chat.offAt)
    assert.isNull(chat.failingSince)
    assert.isNull(chat.heldUntil)
    await pass()
    assert.deepEqual(await work(1), ['sent'])
    assert.deepEqual(urls, [SLACK, TEAMS])
  })

  test('one that accepts nothing for three days is switched off', async ({ assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    standIn({ status: 404, text: '{"error":{"code":"WorkflowNotFound"}}' })
    const chat = await connect(company, { url: TEAMS })
    await apply(job)
    await work()
    await chat.refresh()
    assert.isNull(chat.offAt)
    await chat.merge({ failingSince: DateTime.now().minus({ days: 3 }) }).save()
    await pass()
    assert.deepEqual(await work(1), ['switched_off'])
    await chat.refresh()
    assert.equal(chat.offReason, 'failing')
    const message = await WebhookOffNotification.fromQueue({ webhookId: chat.id })
    await message!.buildWithContents()
    const { subject, text, html } = message!.message.toObject().message
    assert.equal(subject, 'Messages to Microsoft Teams were switched off')
    assert.include(text as string, 'has not accepted anything from us for 3 days')
    assert.include(html as string, 'has not accepted anything from us for 3 days')
  })

  test('a test goes out within the minute, alone, and does not switch it off', async ({
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const posted = standIn(200, { status: 404, text: 'no_service' })
    const chat = await connect(company)
    await apply(job, 'First Fay')
    await work()
    await apply(job, 'Second Sam')
    await sendTest(chat)
    await work()
    assert.lengthOf(posted, 2)
    assert.include(posted[1].raw, 'This is a test')
    assert.notInclude(posted[1].raw, 'Sam')
    await chat.refresh()
    assert.isNull(chat.offAt)
    assert.deepEqual(await rowsOf(chat, 'state'), [['delivered'], ['waiting'], ['failed']])
  })

  test('an address that cannot be read any more sends nothing', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const posted = standIn()
    const chat = await connect(company)
    await chat.merge({ secret: 'from another app key' }).save()
    await sendTest(chat)
    await work()
    assert.lengthOf(posted, 0)
    assert.deepEqual(await rowsOf(chat, 'error'), [['sealed']])
    const page = await client.get(`/employer/chat/${chat.id}`).loginAs(owner).withInertia()
    page.assertStatus(200)
    assert.isNull((page.inertiaProps as any).chat.address)
  })

  test('the address is nowhere but encrypted in its column', async ({ assert }) => {
    const { company } = await createCompany()
    const chat = await connect(company)
    standIn({ status: 500, text: SLACK })
    await apply(await createJob(company))
    await work()
    assert.equal(openAddress(chat), SLACK)
    const stored = [
      await db.from('webhooks'),
      await db.from('webhook_deliveries'),
      await db.from('background_jobs'),
    ]
    assert.notInclude(JSON.stringify(stored), SECRET)
    assert.notInclude(JSON.stringify(stored), 'Quinn')
    const row = await db.from('webhooks').firstOrFail()
    assert.equal(row.url, 'https://hooks.slack.com')
  })

  test('the request goes through the guard, wherever the name leads', async ({ assert }) => {
    const { company } = await createCompany()
    const chat = await connect(company)
    setWebhookFetch(
      createSafeFetch({ lookup: async () => [{ address: '169.254.169.254', family: 4 }] })
    )
    getActiveTestOrFail().cleanup(() => setWebhookFetch(null))
    await sendTest(chat)
    await work()
    assert.deepEqual(await rowsOf(chat, 'state', 'error'), [['failed', 'address']])
  })

  test('the log goes after a month, and what was interrupted is not left waiting', async ({
    assert,
  }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const chat = await connect(company)
    await apply(job)
    await apply(job)
    const [old] = await WebhookDelivery.query().orderBy('id')
    await db
      .from('webhook_deliveries')
      .where('id', old.id)
      .update({ created_at: DateTime.now().minus({ days: 31 }).toJSDate() })
    await db.from('background_jobs').delete()
    await tidyWebhooks()
    assert.deepEqual(await rowsOf(chat, 'error'), [['lost']])
  })
})

test.group('Chat: the pages', (group) => {
  group.each.setup(begin)

  const PAGE = '/employer/chat'

  test('an owner connects channels, and the address does not come back', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company, { title: 'Baker' })
    const { company: stranger } = await createCompany()
    const foreign = await createJob(stranger)
    const add = (fields: object) =>
      client.post(PAGE).loginAs(owner).withCsrfToken().accept('json').json(fields)
    const events = ['application.received']

    const first = await add({ url: SLACK, events })
    first.assertStatus(200)
    const second = await add({ url: TEAMS, events, jobId: job.id })
    second.assertStatus(200)
    await assertStatus(add({ url: SLACK, events }), 422)
    await assertStatus(add({ url: SLACK, events, jobId: job.id }), 422)
    await assertStatus(add({ url: SLACK, events, jobId: foreign.id }), 404)
    await assertStatus(add({ url: SLACK, events: [] }), 422)
    await assertStatus(add({ url: SLACK, events: ['application.moved'] }), 422)
    const refused = await add({ url: 'https://hr.example.com/PASSWORD', events })
    refused.assertStatus(422)
    assert.notInclude(refused.text(), 'PASSWORD')

    const chats = await Webhook.query().orderBy('id')
    assert.deepEqual(
      chats.map(({ service, jobId, companyId }) => [service, jobId, companyId]),
      [
        ['slack', null, company.id],
        ['teams', job.id, company.id],
      ]
    )
    for (const path of [PAGE, `${PAGE}/${chats[0].id}`, `${PAGE}/${chats[1].id}`]) {
      const page = await client.get(path).loginAs(owner).withInertia()
      page.assertStatus(200)
      const props = JSON.stringify(page.inertiaProps)
      assert.notInclude(props, SECRET)
      assert.notInclude(props, chats[0].secret)
      assert.include(props, '… WXYZ')
    }
    const index = await client.get(PAGE).loginAs(owner).withInertia()
    assert.deepEqual((index.inertiaProps as any).jobs, [])
    const log = JSON.stringify(await AuditLog.query().where('company_id', company.id))
    assert.include(log, 'company.chat_add')
    assert.notInclude(log, 'WXYZ')
  })

  test('they are not among the webhooks for programs, and the other way round', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const chat = await connect(company)
    const page = await client.get('/employer/api').loginAs(owner).withInertia()
    assert.deepEqual((page.inertiaProps as any).webhooks, [])
    const path = `/employer/api/webhooks/${chat.id}`
    await assertStatus(client.get(path).loginAs(owner), 404)
    const secret = client.post(`${path}/secret`).loginAs(owner).withCsrfToken().accept('json')
    await assertStatus(secret, 404)
    const program = await Webhook.create({
      companyId: company.id,
      url: 'https://hr.example.com/',
      events: [],
      secret: 'x',
    })
    await assertStatus(client.get(`${PAGE}/${program.id}`).loginAs(owner), 404)
  })

  test('everything about one, for owners of the company only', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const member = await addMember(company)
    const { owner: stranger } = await createCompany()
    const posted = standIn()
    const chat = await connect(company)
    const path = `${PAGE}/${chat.id}`
    const requests = (user: User) => [
      client.get(path).loginAs(user),
      client
        .post(path)
        .loginAs(user)
        .withCsrfToken()
        .accept('json')
        .json({ events: ['interview.finished'] }),
      client.post(`${path}/test`).loginAs(user).withCsrfToken(),
      client.post(`${path}/off`).loginAs(user).withCsrfToken(),
      client.post(`${path}/on`).loginAs(user).withCsrfToken(),
      client.delete(path).loginAs(user).withCsrfToken(),
    ]
    const statuses = async (user: User) => {
      const answers: ApiResponse[] = []
      for (const request of requests(user)) answers.push(await request.redirects(0))
      return new Set(answers.map((answer) => answer.status()))
    }
    assert.deepEqual([...(await statuses(member))], [403])
    assert.deepEqual([...(await statuses(stranger))], [404])
    await assertStatus(client.get(PAGE).loginAs(member), 403)
    await chat.refresh()
    assert.deepEqual(chat.events, CHAT_EVENT_KEYS)
    assert.isNull(chat.offAt)

    assert.includeMembers([200, 302, 303], [...(await statuses(owner))])
    assert.isNull(await Webhook.find(chat.id))
    await work()
    assert.lengthOf(posted, 0)
    const log = await AuditLog.query().where('company_id', company.id).orderBy('id')
    assert.deepEqual(
      log.map(({ action }) => action),
      ['change', 'test', 'off', 'on', 'delete'].map((what) => `company.chat_${what}`)
    )
  })

  test('a new address starts afresh, and without one the old one stays', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const chat = await connect(company)
    const save = (fields: object) =>
      client.post(`${PAGE}/${chat.id}`).loginAs(owner).withCsrfToken().accept('json').json(fields)
    const off = { offAt: DateTime.now(), failingSince: DateTime.now() }
    await chat.merge({ ...off, offReason: 'gone' }).save()
    await assertStatus(save({ events: ['interview.finished'] }), 200)
    await chat.refresh()
    assert.equal(openAddress(chat), SLACK)
    assert.equal(chat.offReason, 'gone')
    await assertStatus(save({ url: TEAMS, events: ['interview.finished'] }), 200)
    await chat.refresh()
    assert.equal(openAddress(chat), TEAMS)
    assert.equal(chat.service, 'teams')
    assert.deepEqual([chat.offAt, chat.offReason, chat.failingSince], [null, null, null])
    // Somebody wanted it to be quiet.
    await chat.merge({ ...off, offReason: 'owner' }).save()
    await assertStatus(save({ url: SLACK, events: ['interview.finished'] }), 200)
    await chat.refresh()
    assert.equal(chat.offReason, 'owner')
  })

  test('a suspended company can stop, but not send', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const chat = await connect(company)
    await company.merge({ suspendedAt: DateTime.now() }).save()
    const post = async (what: string) => {
      const request = client.post(`${PAGE}/${chat.id}/${what}`).loginAs(owner).withCsrfToken()
      const answer = await request.redirects(0)
      return answer.status()
    }
    assert.deepEqual([await post('test'), await post('off'), await post('on')], [403, 302, 403])
  })
})

test('an owner who disconnects a channel does not make an application fail', async ({ assert }) => {
  // Two real transactions, so without the one around the test.
  const companies: Company[] = []
  const users: User[] = []
  try {
    const { company, owner } = await createCompany()
    companies.push(company)
    users.push(owner)
    const candidate = await createUser()
    users.push(candidate)
    const application = await createApplication(await createJob(company), candidate)
    await application.merge({ fetchable: true }).save()
    const chat = await connect(company)
    let deleted = false
    let deletion: Promise<unknown> = Promise.resolve()
    await db.transaction(async (trx) => {
      await tellCompany({ what: 'application_received' }, application.id, trx)
      deletion = Webhook.query()
        .where('id', chat.id)
        .delete()
        .then(() => (deleted = true))
      await new Promise((done) => setTimeout(done, 200))
      assert.isFalse(deleted)
    })
    await deletion
    assert.lengthOf(await rowsOf(chat, 'id'), 0)
  } finally {
    await db.from('background_jobs').delete()
    await removeCommitted(companies, users)
  }
})

test('several workers at once post one message about everybody', async ({ assert }) => {
  const companies: Company[] = []
  const users: User[] = []
  try {
    const { company, owner } = await createCompany()
    companies.push(company)
    users.push(owner)
    const job = await createJob(company)
    const chat = await connect(company)
    for (let n = 0; n < 6; n++) {
      const candidate = await createUser()
      users.push(candidate)
      const application = await createApplication(job, candidate)
      await application.merge({ fetchable: true }).save()
      await tell(application)
    }
    const { webhookJob } = await import('#services/webhook_service')
    const { workOff } = await import('#services/background/worker')
    const posted: string[] = []
    setWebhookFetch(async (_, { body }) => {
      posted.push(body!)
      await new Promise((done) => setTimeout(done, 300))
      return { status: 200, headers: new Headers(), text: 'ok' }
    })
    const now = inMinutes(0).toJSDate()
    await Promise.all([1, 2, 3, 4].map(() => workOff(now, [webhookJob])))
    assert.lengthOf(posted, 1)
    assert.include(posted[0], '6 new applications')
    const states = await rowsOf(chat, 'state', 'attempts')
    assert.deepEqual(states, Array(6).fill(['delivered', 1]))
  } finally {
    setWebhookFetch(null)
    await db.from('background_jobs').delete()
    await removeCommitted(companies, users)
  }
})
