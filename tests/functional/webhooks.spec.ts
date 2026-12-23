import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ApiResponse } from '@japa/api-client'
import { getActiveTestOrFail, test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import AuditLog from '#models/audit_log'
import type Company from '#models/company'
import CompanyMember from '#models/company_member'
import Application from '#models/application'
import Interview from '#models/interview'
import type User from '#models/user'
import Webhook from '#models/webhook'
import WebhookDelivery from '#models/webhook_delivery'
import WebhookOffNotification from '#mails/webhook_off_notification'
import { CHOSEN_EVENT_KEYS, ERASED, WEBHOOK_RETRIES, type ChosenEvent } from '#domain/public_api'
import { deleteAccount } from '#services/account_deletion'
import { change } from '#services/interview_service'
import { previewOf, saveDraft, sendOffer } from '#services/offer_service'
import { moveApplication } from '#services/pipeline_service'
import { SafeFetchError, createSafeFetch, type SafeRequest } from '#services/safe_fetch'
import {
  changeSecret,
  makeSecret,
  recordApplicationEvent,
  sendAgain,
  sendTest,
  setWebhookFetch,
  signature,
  switchOff,
  switchOn,
  tidyWebhooks,
} from '#services/webhook_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
} from '#tests/helpers'

type Sent = { url: string; headers: Record<string, string>; body: any; raw: string }

/** Stands for every receiver. Answers with the statuses in turn, then the last one for ever. */
function receiver(...answers: Array<number | SafeFetchError>) {
  const sent: Sent[] = []
  setWebhookFetch(async (url: string, { headers, body }: SafeRequest) => {
    sent.push({ url, headers: headers!, body: JSON.parse(body!), raw: body! })
    const answer = answers.length > 1 ? answers.shift()! : (answers[0] ?? 200)
    if (typeof answer !== 'number') throw answer
    return { status: answer, headers: new Headers(), text: 'SECRET ANSWER' }
  })
  getActiveTestOrFail().cleanup(() => setWebhookFetch(null))
  return sent
}

const timeout = () => new SafeFetchError('timeout', 'No answer within 10 seconds.')

async function addWebhook(
  company: Company,
  events: ChosenEvent[] = CHOSEN_EVENT_KEYS,
  url = 'https://hr.example.com/hook?key=PASSWORD'
) {
  const { secret, sealed } = makeSecret()
  const webhook = await Webhook.create({ companyId: company.id, url, events, secret: sealed })
  return { webhook, secret }
}

async function setup(events?: ChosenEvent[]) {
  const { company, owner } = await createCompany()
  const job = await createJob(company)
  return { company, owner, job, ...(await addWebhook(company, events)) }
}

const deliveries = (webhook?: Webhook) => {
  const query = WebhookDelivery.query().orderBy('id')
  if (webhook) query.where('webhook_id', webhook.id)
  return query
}
const inMinutes = (minutes: number) => DateTime.now().plus({ minutes, seconds: 5 })
/** A little ahead, because the clock of a virtual machine can go back by a moment. */
const drain = (at?: DateTime) => drainJobs(at ?? DateTime.now().plus({ seconds: 5 }))
async function webhookResults(at?: DateTime) {
  const results = await drain(at)
  return results
    .filter(({ kind }) => kind === 'webhook')
    .map(({ state, result }) => result ?? state)
}

/** Some columns of the log, a list per row. */
async function logged(webhook: Webhook | undefined, ...columns: Array<keyof WebhookDelivery>) {
  const rows = await deliveries(webhook)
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

test.group('Webhooks: what is told', (group) => {
  group.each.setup(begin)

  test('applying, moving, withdrawing and the end of an interview', async ({ client, assert }) => {
    const { company, owner, job, webhook } = await setup()
    const sent = receiver()
    const candidate = await createUser({ fullName: 'Quinn Quill', email: 'quinn@example.com' })
    await client
      .post(`/jobs/${job.id}/apply`)
      .loginAs(candidate)
      .withCsrfToken()
      .file('cv', 'tests/fixtures/cv.pdf')
      .redirects(0)
    const application = await createApplication(await createJob(company), candidate)
    const { id: applied } = await db
      .from('applications')
      .where({ candidate_id: candidate.id, job_id: job.id })
      .firstOrFail()
    await moveApplication(application, 'reviewing', owner, company)
    const interview = await Interview.create({
      applicationId: applied,
      status: 'active',
      expiresAt: DateTime.now().minus({ minutes: 1 }),
      termsVersion: 1,
    })
    await change(interview.id, () => {})
    await client
      .post(`/applications/${applied}/withdraw`)
      .loginAs(candidate)
      .withCsrfToken()
      .redirects(0)

    await drain()
    const recorded = await logged(webhook, 'eventType', 'data')
    // The order of sending is not promised, and depends on the clock.
    assert.sameDeepMembers(
      sent.map(({ body }) => [body.type, body.data]),
      recorded
    )
    assert.deepEqual(recorded, [
      ['application.received', { application_id: applied, job_id: job.id }],
      ['application.moved', { application_id: application.id, job_id: application.jobId }],
      ['interview.finished', { application_id: applied, job_id: job.id }],
      ['application.withdrawn', { application_id: applied, job_id: job.id }],
    ])
    // Numbers, and nothing about who it is or how it went.
    const said = JSON.stringify([sent, await deliveries(webhook), await db.from('background_jobs')])
    for (const told of ['Quinn', 'quinn@', 'reviewing', 'SECRET ANSWER']) {
      assert.notInclude(said, told)
    }
    for (const { body } of sent) {
      assert.sameMembers(Object.keys(body), ['id', 'type', 'created_at', 'data'])
      assert.approximately(Date.parse(body.created_at), Date.now(), 60_000)
    }
  })

  test('only what was asked for, only to that company, and once per address', async ({
    assert,
  }) => {
    const { company, owner, job, webhook } = await setup(['application.moved'])
    const { webhook: second } = await addWebhook(company, ['application.moved'])
    const { webhook: other } = await addWebhook(company, ['application.received'])
    const { webhook: stranger } = await setup()
    const sent = receiver()
    await moveApplication(await createApplication(job), 'reviewing', owner, company)
    assert.lengthOf(await deliveries(webhook), 1)
    assert.lengthOf(await deliveries(second), 1)
    assert.lengthOf(await deliveries(other), 0)
    assert.lengthOf(await deliveries(stranger), 0)
    await drain()
    assert.lengthOf(sent, 2)
    assert.equal(sent[0].body.id, sent[1].body.id)
  })

  test('sending an offer moves the application too', async ({ assert }) => {
    const { owner, job, webhook } = await setup(['application.moved'])
    receiver()
    const { id } = await createApplication(job, await createUser(), 'interview')
    const application = await Application.query()
      .where('id', id)
      .preload('job', (query) => query.preload('company'))
      .firstOrFail()
    for (const amount of [50, 60]) {
      const draft = await saveDraft(application, owner, {
        body: 'Welcome',
        terms: {
          role: 'Cook',
          kind: 'employee',
          pay: { cents: amount * 100, currency: 'EUR', period: 'hour' },
          hoursPerWeek: 40,
          startDate: DateTime.now().plus({ days: 30 }).toISODate(),
          endDate: null,
          validUntil: DateTime.now().plus({ days: 7 }).toISODate(),
        },
      })
      const { hash } = await previewOf(draft, application, owner)
      await sendOffer(draft, owner, hash)
    }
    // Once: the second offer finds the application in that stage already.
    assert.deepEqual(await logged(webhook, 'eventType', 'data'), [
      ['application.moved', { application_id: id, job_id: job.id }],
    ])
  })

  test('a deleted account is told to everybody, asked for or not', async ({ assert }) => {
    const { company, job, webhook } = await setup([])
    const { webhook: off } = await addWebhook(company)
    await switchOff(off)
    const sent = receiver()
    const candidate = await createUser()
    const application = await createApplication(job, candidate)
    await deleteAccount(candidate)

    assert.deepEqual(await logged(undefined, 'webhookId', 'eventType', 'state', 'error'), [
      [webhook.id, ERASED, 'waiting', null],
      [off.id, ERASED, 'failed', 'off'],
    ])
    await drain()
    assert.lengthOf(sent, 1)
    assert.deepEqual(sent[0].body.data, { application_id: application.id, job_id: job.id })
    // Waits for as long as it takes, unlike the rest of the log.
    await db.from('webhook_deliveries').update({ created_at: '2026-01-01T00:00:00Z' })
    await tidyWebhooks()
    assert.deepEqual(await logged(undefined, 'webhookId'), [[off.id]])
    await switchOn(off)
    await drain()
    assert.lengthOf(sent, 2)
    assert.equal(sent[1].body.id, sent[0].body.id)
    assert.deepEqual(await logged(off, 'state'), [['delivered']])
  })

  test('a change that does not happen is not told', async ({ assert }) => {
    const { job, webhook } = await setup()
    const application = await createApplication(job)
    await db
      .transaction(async (trx) => {
        await recordApplicationEvent('application.moved', application.id, trx)
        assert.lengthOf(await WebhookDelivery.query({ client: trx }), 1)
        throw new Error('no')
      })
      .catch(() => {})
    assert.lengthOf(await deliveries(webhook), 0)
    assert.lengthOf(await webhookResults(), 0)
  })

  test('nothing is told to a company that is suspended or has nobody left', async ({ assert }) => {
    const { company, job, webhook } = await setup()
    const sent = receiver()
    const candidate = await createUser()
    const application = await createApplication(job, candidate)
    const tell = () =>
      db.transaction((trx) => recordApplicationEvent('application.moved', application.id, trx))

    // Suspended before it was sent, and before it happened.
    await tell()
    await company.merge({ suspendedAt: DateTime.now() }).save()
    await tell()
    await drain()
    assert.lengthOf(await deliveries(webhook), 1)
    assert.deepEqual(await logged(webhook, 'error'), [['suspended']])
    await company.merge({ suspendedAt: null }).save()
    await CompanyMember.query().where('company_id', company.id).delete()
    await tell()
    assert.lengthOf(await deliveries(webhook), 1)
    assert.lengthOf(sent, 0)

    // But a copy has to go in any case.
    await deleteAccount(candidate)
    await drain()
    assert.deepEqual(
      sent.map(({ body }) => body.type),
      [ERASED]
    )
  })
})

test.group('Webhooks: signing', (group) => {
  group.each.setup(begin)

  test('the signature is the one of the standard', ({ assert }) => {
    // The example of https://github.com/standard-webhooks/standard-webhooks
    assert.equal(
      signature(
        'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
        'msg_p5jXN8AQM9LWM0D4loKWxJek',
        1614265330,
        '{"test": 2432232314}'
      ),
      'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE='
    )
  })

  test('the code in the documentation accepts ours and nothing else', async ({ assert }) => {
    const { webhook, secret } = await setup()
    const sent = receiver()
    await sendTest(webhook)
    const newSecret = await changeSecret(webhook)
    await drain()

    const docs = readFileSync(app.makePath('docs/public-api.md'), 'utf8')
    const code = /```js\n(.*?export function isFromJobPortal.*?)```/s.exec(docs)![1]
    const { isFromJobPortal } = await import(
      `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
    )
    const [{ headers, raw }] = sent
    // Both, for a day after the change.
    assert.isTrue(isFromJobPortal(headers, raw, newSecret))
    assert.isTrue(isFromJobPortal(headers, raw, secret))
    assert.isFalse(isFromJobPortal(headers, raw, makeSecret().secret))
    assert.isFalse(isFromJobPortal(headers, `${raw} `, secret))
    const old = String(Number(headers['webhook-timestamp']) - 600)
    assert.isFalse(isFromJobPortal({ ...headers, 'webhook-timestamp': old }, raw, secret))
    const late = signature(secret, headers['webhook-id'], Number(old), raw)
    assert.isFalse(
      isFromJobPortal(
        { ...headers, 'webhook-timestamp': old, 'webhook-signature': late },
        raw,
        secret
      )
    )
    assert.isFalse(isFromJobPortal({}, raw, secret))

    await db.from('webhooks').update({ old_secret_until: '2026-01-01T00:00:00Z' })
    await tidyWebhooks()
    await webhook.refresh()
    assert.isNull(webhook.oldSecret)
    await sendTest(webhook)
    await drain()
    assert.isFalse(isFromJobPortal(sent[1].headers, sent[1].raw, secret))
    assert.isTrue(isFromJobPortal(sent[1].headers, sent[1].raw, newSecret))
  })

  test('a secret that cannot be read any more sends nothing', async ({ assert }) => {
    const { webhook } = await setup()
    const sent = receiver()
    await webhook.merge({ secret: 'from another app key' }).save()
    await sendTest(webhook)
    await drain()
    assert.lengthOf(sent, 0)
    assert.deepEqual(await logged(webhook, 'error'), [['secret']])
  })
})

test.group('Webhooks: sending', (group) => {
  group.each.setup(begin)

  const tell = async (job: Parameters<typeof createApplication>[0]) => {
    const application = await createApplication(job)
    await db.transaction((trx) =>
      recordApplicationEvent('application.received', application.id, trx)
    )
  }

  test('a failure is tried again with the same id, until it works', async ({ assert }) => {
    const { job, webhook } = await setup()
    const sent = receiver(500, 302, 204)
    await tell(job)
    assert.deepEqual(await webhookResults(), ['retry'])
    let [row] = await deliveries(webhook)
    assert.deepInclude(row.$attributes, {
      state: 'waiting',
      attempts: 1,
      responseStatus: 500,
      error: 'status',
    })
    await webhook.refresh()
    assert.isNotNull(webhook.failingSince)
    // Not before its time.
    assert.lengthOf(await webhookResults(), 0)
    await webhookResults(inMinutes(1))
    await webhookResults(inMinutes(5))
    ;[row] = await deliveries(webhook)
    assert.deepInclude(row.$attributes, {
      state: 'delivered',
      attempts: 3,
      responseStatus: 204,
      error: null,
    })
    assert.lengthOf(new Set(sent.map(({ headers }) => headers['webhook-id'])), 1)
    assert.lengthOf(new Set(sent.map(({ raw }) => raw)), 1)
    await webhook.refresh()
    assert.isNull(webhook.failingSince)
  })

  test('after the last try it is failed, and not a failed job of the site', async ({ assert }) => {
    const { job, webhook } = await setup()
    const sent = receiver(500)
    await tell(job)
    for (const minutes of [0, ...WEBHOOK_RETRIES]) await webhookResults(inMinutes(minutes))
    assert.lengthOf(sent, WEBHOOK_RETRIES.length + 1)
    assert.deepEqual(await logged(webhook, 'state'), [['failed']])
    assert.lengthOf(await db.from('background_jobs').where('status', 'failed'), 0)
  })

  test('no address, secret or answer gets into the queue', async ({ assert }) => {
    const { job, secret } = await setup()
    receiver(500)
    await tell(job)
    await webhookResults()
    const [row] = await db.from('background_jobs').where('kind', 'webhook')
    assert.equal(row.last_error, 'HTTP_500')
    for (const text of ['example.com', 'PASSWORD', secret, 'SECRET']) {
      assert.notInclude(JSON.stringify(row), text)
    }
  })

  test('an address that lets us wait is left alone for a moment', async ({ assert }) => {
    const { job, webhook } = await setup()
    const sent = receiver(timeout(), 200)
    await tell(job)
    await tell(job)
    await webhookResults()
    assert.lengthOf(sent, 1)
    assert.sameDeepMembers(await logged(webhook, 'error', 'attempts'), [
      ['timeout', 1],
      ['held', 0],
    ])
    await db.from('webhooks').update({ held_until: new Date() })
    await webhookResults(inMinutes(1))
    assert.lengthOf(sent, 3)
    await webhook.refresh()
    assert.isNull(webhook.heldUntil)
  })

  test('a slow receiver does not take the place of the emails', async ({ assert }) => {
    const { webhookJob } = await import('#services/webhook_service')
    assert.deepEqual(webhookJob.lane, { name: 'webhooks', limit: 5 })
  })

  test('it is switched off after three days, and the owners get one mail', async ({ assert }) => {
    const { company, owner, job, webhook } = await setup()
    await addMember(company)
    const second = await addMember(company, 'owner')
    receiver(500)
    await tell(job)
    await tell(job)
    await webhookResults()
    await webhook.refresh()
    assert.isNull(webhook.offAt)
    await db
      .from('webhooks')
      .update({ failing_since: DateTime.now().minus({ days: 3 }).toJSDate() })
    await webhookResults(inMinutes(1))

    await webhook.refresh()
    assert.equal(webhook.offReason, 'failing')
    assert.deepEqual(await logged(webhook, 'state'), [['failed'], ['failed']])
    mails.assertQueuedCount(WebhookOffNotification, 1)
    mails.assertQueued(WebhookOffNotification, ({ message }) => message.hasTo(owner.email))
    const message = new WebhookOffNotification([owner.email, second.email], webhook)
    await message.buildWithContents()
    const written = JSON.stringify(message.message.toObject().message)
    assert.include(written, 'hr.example.com')
    assert.notInclude(written, 'PASSWORD')

    // Nothing new is written down for it.
    await tell(job)
    assert.lengthOf(await deliveries(webhook), 2)
    assert.isNotNull(await WebhookOffNotification.fromQueue({ webhookId: webhook.id }))
    await switchOn(webhook)
    assert.isNull(await WebhookOffNotification.fromQueue({ webhookId: webhook.id }))
  })

  test('failed tests do not count, and are not repeated', async ({ assert }) => {
    const { webhook } = await setup()
    receiver(500)
    await sendTest(webhook)
    await webhookResults()
    assert.deepEqual(await logged(webhook, 'state'), [['failed']])
    await webhook.refresh()
    assert.isNull(webhook.failingSince)
  })

  test('sending again works for what arrived, what failed and what waits', async ({ assert }) => {
    const { job, webhook } = await setup()
    const sent = receiver(200, 200, 500, 200)
    await tell(job)
    await webhookResults()
    let [row] = await deliveries(webhook)
    // Two clicks are one more time.
    await sendAgain(row)
    await sendAgain(row)
    await webhookResults()
    assert.lengthOf(sent, 2)
    ;[row] = await deliveries(webhook)
    await sendAgain(row)
    await webhookResults()
    assert.lengthOf(sent, 3)
    // It would wait for a minute now.
    await sendAgain(row)
    await webhookResults()
    assert.lengthOf(sent, 4)
    ;[row] = await deliveries(webhook)
    assert.equal(row.state, 'delivered')
  })

  test('a deletion that failed is tried again every day', async ({ assert }) => {
    const { job, webhook } = await setup()
    const sent = receiver(500)
    const candidate = await createUser()
    await createApplication(job, candidate)
    await deleteAccount(candidate)
    for (const minutes of [0, ...WEBHOOK_RETRIES]) await webhookResults(inMinutes(minutes))
    assert.deepEqual(await logged(webhook, 'state'), [['failed']])
    await tidyWebhooks()
    assert.deepEqual(await logged(webhook, 'state'), [['failed']])
    await db
      .from('webhook_deliveries')
      .update({ last_attempt_at: DateTime.now().minus({ days: 1, minutes: 1 }).toJSDate() })
    const before = sent.length
    await tidyWebhooks()
    await webhookResults()
    assert.lengthOf(sent, before + 1)
  })

  test('the log is kept for a month, and what was interrupted is not left waiting', async ({
    assert,
  }) => {
    const { job, webhook } = await setup()
    receiver()
    await tell(job)
    await tell(job)
    await tell(job)
    const [old, lost, fine] = await deliveries(webhook)
    await db.from('background_jobs').where('key', `webhook:${lost.id}`).delete()
    await db
      .from('webhook_deliveries')
      .where('id', old.id)
      .update({ created_at: DateTime.now().minus({ days: 31 }).toJSDate() })
    await tidyWebhooks()
    assert.deepEqual(await logged(webhook, 'id', 'state', 'error'), [
      [lost.id, 'failed', 'lost'],
      [fine.id, 'waiting', null],
    ])
    // The job of the deleted one finds nothing and is done.
    assert.sameMembers(await webhookResults(), ['gone', 'sent'])
  })

  test('the request really goes through the guard', async ({ assert }) => {
    const { company } = await createCompany()
    for (const url of [
      'https://127.0.0.1/hook',
      'https://169.254.169.254/latest',
      'https://localhost/hook',
      'http://example.com/hook',
    ]) {
      const { webhook } = await addWebhook(company, [], url)
      await sendTest(webhook)
      await webhookResults()
      const [row] = await deliveries(webhook)
      assert.equal(row.error, 'address', url)
      assert.isNull(row.responseStatus)
    }
  })

  test('over a real connection: slow, large and moved answers', async ({ assert }) => {
    const folder = mkdtempSync(join(tmpdir(), 'webhooks-'))
    const files = [join(folder, 'key.pem'), join(folder, 'cert.pem')]
    execFileSync(
      'openssl',
      [
        ...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'],
        ...['-keyout', files[0], '-out', files[1], '-days', '2', '-subj', '/CN=hr.test'],
        ...['-addext', 'subjectAltName=DNS:hr.test'],
      ],
      { stdio: 'ignore' }
    )
    const [key, cert] = files.map((file) => readFileSync(file, 'utf8'))
    rmSync(folder, { recursive: true })
    const seen: string[] = []
    const server = https.createServer({ key, cert }, async (request, response) => {
      let body = ''
      for await (const chunk of request) body += chunk
      seen.push(`${request.method} ${request.url} ${JSON.parse(body).type}`)
      if (request.url === '/large') response.end('x'.repeat(65 * 1024))
      else if (request.url === '/moved') response.writeHead(307, { location: '/ok' }).end()
      else if (request.url === '/ok') response.end('thanks')
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const guarded = createSafeFetch({
      lookup: async () => [{ address: '127.0.0.1', family: 4 }],
      isAllowed: () => true,
      ca: cert,
    })
    setWebhookFetch((url, request) => guarded(url, { ...request, timeoutMs: 700 }))
    getActiveTestOrFail().cleanup(async () => {
      setWebhookFetch(null)
      server.closeAllConnections()
      await new Promise((done) => server.close(done))
    })

    const { port } = server.address() as AddressInfo
    const { company } = await createCompany()
    const results: Record<string, unknown> = {}
    for (const path of ['ok', 'large', 'moved', 'slow']) {
      const { webhook } = await addWebhook(company, [], `https://hr.test:${port}/${path}`)
      await sendTest(webhook)
      await webhookResults()
      const [{ state, error, responseStatus }] = await deliveries(webhook)
      results[path] = [state, error, responseStatus]
    }
    assert.deepEqual(results, {
      ok: ['delivered', null, 200],
      large: ['failed', 'too_large', null],
      moved: ['failed', 'status', 307],
      slow: ['failed', 'timeout', null],
    })
    assert.deepEqual(
      seen,
      ['ok', 'large', 'moved', 'slow'].map((path) => `POST /${path} webhook.test`)
    )
  })
})

test.group('Webhooks: the pages', (group) => {
  group.each.setup(begin)

  const PAGE = '/employer/api/webhooks'

  test('an owner adds one and sees the secret once', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const response = await client
      .post(PAGE)
      .loginAs(owner)
      .withCsrfToken()
      .accept('json')
      .json({ url: 'https://hr.example.com/hook?key=PASSWORD#x', events: ['application.moved'] })
    response.assertStatus(200)
    response.assertHeader('cache-control', 'no-store')
    const { id, secret } = response.body()
    assert.match(secret, /^whsec_[A-Za-z0-9+/]{43}=$/)
    const webhook = await Webhook.findOrFail(id)
    assert.equal(webhook.companyId, company.id)
    assert.equal(webhook.url, 'https://hr.example.com/hook?key=PASSWORD')
    assert.notInclude(webhook.secret, secret.slice(6))
    const log = await AuditLog.findByOrFail('action', 'company.webhook_create')
    assert.deepEqual(log.meta, { server: 'hr.example.com' })

    const page = await client.get(`${PAGE}/${id}`).loginAs(owner).withInertia()
    page.assertInertiaComponent('employer/integrations/webhook')
    assert.notInclude(JSON.stringify(page.inertiaProps), 'whsec_')
    assert.notInclude(JSON.stringify(page.inertiaProps), webhook.secret)
  })

  test('addresses that lead inside are refused at the form', async ({ client, assert }) => {
    const { owner } = await createCompany()
    for (const url of [
      'http://hr.example.com/',
      'https://localhost/',
      'https://10.0.0.1/',
      'https://user:pass@hr.example.com/',
      'https://db/',
      'nonsense',
    ]) {
      const response = await client
        .post(PAGE)
        .loginAs(owner)
        .withCsrfToken()
        .accept('json')
        .json({ url, events: [] })
      response.assertStatus(422)
    }
    assert.lengthOf(await Webhook.all(), 0)
  })

  test('everything about one, for owners of the company only', async ({ client, assert }) => {
    const { company, owner, webhook } = await setup()
    receiver()
    const member = await addMember(company)
    const { owner: stranger } = await createCompany()
    await sendTest(webhook)
    await drain()
    const [delivery] = await deliveries(webhook)
    const path = `${PAGE}/${webhook.id}`
    const requests = (user: User) => [
      client.get(path).loginAs(user),
      client
        .put(path)
        .loginAs(user)
        .withCsrfToken()
        .json({ url: 'https://new.example.com/', events: ['application.moved'] }),
      client.post(`${path}/test`).loginAs(user).withCsrfToken(),
      client.post(`${path}/deliveries/${delivery.id}/again`).loginAs(user).withCsrfToken(),
      client.post(`${path}/secret`).loginAs(user).withCsrfToken().accept('json'),
      client.post(`${path}/off`).loginAs(user).withCsrfToken(),
      client.post(`${path}/on`).loginAs(user).withCsrfToken(),
      client.delete(path).loginAs(user).withCsrfToken(),
    ]
    for (const request of requests(member)) {
      const response = await request.redirects(0)
      response.assertStatus(403)
    }
    for (const request of requests(stranger)) {
      const response = await request.redirects(0)
      response.assertStatus(404)
    }
    await webhook.refresh()
    assert.equal(webhook.url, 'https://hr.example.com/hook?key=PASSWORD')
    assert.isNull(webhook.offAt)
    assert.lengthOf(await deliveries(webhook), 1)

    for (const request of requests(owner)) {
      const response = await request.redirects(0)
      assert.include([200, 302, 303], response.status())
    }
    assert.isNull(await Webhook.find(webhook.id))
    const log = await AuditLog.query().where('company_id', company.id).orderBy('id')
    assert.deepEqual(
      log.map(({ action }) => action),
      [
        'company.webhook_update',
        'company.webhook_send',
        'company.webhook_send',
        'company.webhook_secret',
        'company.webhook_off',
        'company.webhook_on',
        'company.webhook_delete',
      ]
    )
    assert.notInclude(JSON.stringify(log), 'PASSWORD')
  })

  test('a delivery of another webhook cannot be sent through this one', async ({
    client,
    assert,
  }) => {
    const { owner, webhook } = await setup()
    const { webhook: foreign } = await setup()
    receiver()
    await sendTest(foreign)
    await drain()
    const [delivery] = await deliveries(foreign)
    const response = await client
      .post(`${PAGE}/${webhook.id}/deliveries/${delivery.id}/again`)
      .loginAs(owner)
      .withCsrfToken()
    response.assertStatus(404)
    assert.lengthOf(await webhookResults(), 0)
  })

  test('a suspended company can stop, but not send', async ({ client, assert }) => {
    const { company, owner, webhook } = await setup()
    await company.merge({ suspendedAt: DateTime.now() }).save()
    const post = (what: string) =>
      client.post(`${PAGE}/${webhook.id}/${what}`).loginAs(owner).withCsrfToken().redirects(0)
    await assertStatus(post('test'), 403)
    await assertStatus(post('off'), 302)
    await assertStatus(post('on'), 403)
    await webhook.refresh()
    assert.equal(webhook.offReason, 'owner')
  })
})

test('an owner who deletes a webhook does not make an application fail', async ({ assert }) => {
  // Two real transactions, so without the one around the test.
  const { company, owner, job, webhook } = await setup()
  const application = await createApplication(job)
  let deleted = false
  let deletion: Promise<unknown> = Promise.resolve()
  await db.transaction(async (trx) => {
    await recordApplicationEvent('application.moved', application.id, trx)
    deletion = Webhook.query()
      .where('id', webhook.id)
      .delete()
      .then(() => (deleted = true))
    await new Promise((done) => setTimeout(done, 200))
    assert.isFalse(deleted)
  })
  await deletion
  assert.lengthOf(await deliveries(webhook), 0)

  await db.from('background_jobs').delete()
  await db.from('companies').where('id', company.id).delete()
  await db.from('users').whereIn('id', [owner.id, application.candidateId!]).delete()
})
