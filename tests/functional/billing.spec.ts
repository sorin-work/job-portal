import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import type Application from '#models/application'
import AuditLog from '#models/audit_log'
import BillingAccount from '#models/billing_account'
import Company from '#models/company'
import ContactRequest from '#models/contact_request'
import CompanyMember from '#models/company_member'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import Job from '#models/job'
import TalentProfile from '#models/talent_profile'
import type User from '#models/user'
import BillingNotification from '#mails/billing_notification'
import { definePlans, type Limited } from '#domain/plans'
import { deleteAccount } from '#services/account_deletion'
import { allowance, countSearch } from '#services/billing/allowance'
import { startCheckout, syncAccount } from '#services/billing/billing_service'
import { receiveBillingWebhook } from '#services/billing/events'
import MockBilling, { type MockBillingAction } from '#services/billing/mock'
import { billing, swapBilling } from '#services/billing/registry'
import { keepPlansRight } from '#services/billing/upkeep'
import { invite, inviteOnApplying } from '#services/interview_service'
import { PaymentProviderError } from '#services/payments/provider'
import { addSkill } from '#services/profile_service'
import { switchOn } from '#services/talent_service'
import { parseTalentSearch } from '#domain/talent_search'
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

const plans = definePlans({
  free: { name: 'Free', limits: { open_adverts: 1, interviews: 2, talent_searches: 2 } },
  paid: [
    {
      key: 'small',
      name: 'Small',
      price: 'mock_price_small',
      limits: { open_adverts: 3, interviews: 5, talent_searches: 5 },
    },
    {
      key: 'big',
      name: 'Big',
      price: 'mock_price_big',
      limits: { open_adverts: null, interviews: 9, talent_searches: null },
    },
  ],
})

/** The mock provider with small plans until the test is over. */
function useMockBilling() {
  const mock = new MockBilling({ secret: 'billing-secret' })
  return { mock, restore: swapBilling({ provider: mock, plans }) }
}

/** One group whose tests are rolled back. */
function setup(group: any) {
  let used: ReturnType<typeof useMockBilling>
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    used = useMockBilling()
    mail.fake()
    return async () => {
      mail.restore()
      used.restore()
      await rollback()
    }
  })
  return () => used.mock
}

const accountOf = (company: Company) =>
  BillingAccount.query().where('company_id', company.id).firstOrFail()

/** Sends the event as the provider would, and lets a worker handle it. */
async function send(mock: MockBilling, event: { body: string; headers: object }) {
  await receiveBillingWebhook(mock, event.body, event.headers as any)
  return drainJobs()
}

async function happens(mock: MockBilling, company: Company, action: MockBillingAction) {
  const { customerId } = await accountOf(company)
  await send(mock, await mock.act(customerId!, action))
}

/** A company that has bought a plan and whose payment is confirmed. */
async function subscribed(mock: MockBilling, plan = 'small') {
  const made = await createCompany()
  await buy(mock, made.company, plan)
  return made
}

async function buy(mock: MockBilling, company: Company, plan = 'small') {
  await startCheckout(company, plan)
  const { checkoutId } = await accountOf(company)
  await send(mock, await mock.act(checkoutId!, 'pay'))
}

async function limitOf(company: Company) {
  const { limit } = await allowance(company.id, 'open_adverts')
  return limit
}

async function usedOf(companyId: number, what: Limited) {
  const { used } = await allowance(companyId, what)
  return used
}

/** One column of the account, read again. */
async function fieldOf<K extends keyof BillingAccount>(company: Company, field: K) {
  const account = await accountOf(company)
  return account[field]
}

/** Whether the provider has deleted a customer. */
async function isGone(mock: MockBilling, customerId: string) {
  const { gone } = await mock.read('customer', customerId)
  return gone
}

async function timesChosen() {
  const rows = await AuditLog.query().where('action', 'company.plan_choose')
  return rows.length
}

function post(client: ApiClient, user: User, url: string, body = {}) {
  return client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0)
}

async function page(client: ApiClient, user: User, url = '/employer/billing') {
  const response = await client.get(url).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as Record<string, any>
}

async function shownOn(client: ApiClient, user: User, prop: string, url?: string) {
  const props = await page(client, user, url)
  return props[prop]
}

async function withGuide(job: Job, inviteEveryone = false) {
  return InterviewGuide.create({
    jobId: job.id,
    enabled: true,
    inviteEveryone,
    topics: ['One', 'Two', 'Three'].map((title) => ({ title, lookFor: null })),
    minutes: 30,
    maxQuestions: 9,
  })
}

/** Somebody who applied for the advert, with the company loaded as the app does. */
async function applicant(job: Job): Promise<Application> {
  const application = await createApplication(job, undefined, 'reviewing')
  await application.load('job', (query) => query.preload('company'))
  return application
}

test.group('Plans: switched off', (group) => {
  group.each.setup(async () => {
    const restore = swapBilling(null)
    const rollback = await testUtils.db().withGlobalTransaction()
    return async () => {
      restore()
      await rollback()
    }
  })

  test('nothing is there and nobody has a limit', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    for (let i = 0; i < 8; i++) await createJob(company)
    const draft = await createJob(company, { status: 'draft' })
    await post(client, owner, `/employer/jobs/${draft.id}/publish`)
    await draft.refresh()
    assert.equal(draft.status, 'published')
    assert.deepEqual(await allowance(company.id, 'interviews'), {
      allowed: true,
      used: 0,
      limit: null,
      why: null,
    })
    assert.isNull(await countSearch(company.id, parseTalentSearch({ q: 'cook' })))
    assert.lengthOf(await db.from('talent_search_uses').where('company_id', company.id), 0)

    const shown = await client.get('/employer/billing').loginAs(owner)
    shown.assertStatus(404)
    for (const url of ['/employer/billing/checkout', '/employer/billing/portal']) {
      const response = await post(client, owner, url, { plan: 'small' })
      response.assertStatus(404)
    }
    const webhook = await client.post('/webhooks/billing/mock').json({})
    webhook.assertStatus(404)
    assert.isFalse(await shownOn(client, owner, 'hasPlans', '/employer/company'))
    await keepPlansRight()
  })
})

test.group('Plans: choosing one', (group) => {
  const mock = setup(group)

  test('coming back proves nothing; the event does', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    assert.equal(await shownOn(client, owner, 'plan'), 'Free')

    const response = await post(client, owner, '/employer/billing/checkout', { plan: 'small' })
    const { checkoutId } = await accountOf(company)
    response.assertHeader('location', `/billing/mock/checkout/${checkoutId}`)

    let props = await page(client, owner, '/employer/billing?paid=1')
    assert.equal(props.plan, 'Free')
    assert.isTrue(props.waiting)

    // The money is there, and nobody has told us yet.
    const event = await mock().act(checkoutId!, 'pay')
    props = await page(client, owner, '/employer/billing?paid=1')
    assert.equal(props.plan, 'Free')
    assert.equal(await limitOf(company), 1)

    await send(mock(), event)
    props = await page(client, owner, '/employer/billing?paid=1')
    assert.equal(props.plan, 'Small')
    assert.equal(props.standing, 'running')
    assert.isFalse(props.waiting)
    assert.isFalse(props.mayBuy)
    assert.equal(await limitOf(company), 3)
    assert.equal(await timesChosen(), 1)
  })

  test('the page has no number of the provider in it', async ({ client, assert }) => {
    const { company, owner } = await subscribed(mock())
    const account = await accountOf(company)
    const text = JSON.stringify(await page(client, owner))
    for (const secret of [account.customerId, account.subscriptionId, account.price]) {
      assert.notInclude(text, secret!)
    }
  })

  test('only owners see it, and nobody else may start anything', async ({ client, assert }) => {
    const { company } = await createCompany()
    const { owner: stranger } = await createCompany()
    const member = await addMember(company)
    const candidate = await createUser()
    const shown = await client.get('/employer/billing').loginAs(member)
    shown.assertStatus(403)
    for (const url of ['/employer/billing/checkout', '/employer/billing/portal']) {
      const response = await post(client, member, url, { plan: 'small' })
      response.assertStatus(403)
    }
    const refused = await post(client, candidate, '/employer/billing/checkout', { plan: 'small' })
    assert.notInclude(refused.header('location') ?? '', '/billing/mock')
    assert.lengthOf(await BillingAccount.query().where('company_id', company.id), 0)

    // The pages of the mock belong to the company as well.
    await startCheckout(company, 'small')
    const { checkoutId } = await accountOf(company)
    for (const user of [member, stranger]) {
      const url = `/billing/mock/checkout/${checkoutId}`
      const seen = await client.get(url).loginAs(user)
      seen.assertStatus(404)
      const pressed = await post(client, user, url, { action: 'pay' })
      pressed.assertStatus(404)
    }
  })

  test('a plan that is not sold, an unconfirmed address, a suspended company', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await createCompany()
    const choose = () => post(client, owner, '/employer/billing/checkout', { plan: 'small' })
    const unknown = await post(client, owner, '/employer/billing/checkout', { plan: 'free' })
    unknown.assertHeader('location', '/employer/billing')

    await owner.merge({ emailVerifiedAt: null }).save()
    const unverified = await choose()
    unverified.assertHeader('location', '/employer/billing')
    await owner.merge({ emailVerifiedAt: DateTime.now() }).save()

    await company.merge({ suspendedAt: DateTime.now() }).save()
    const suspended = await choose()
    suspended.assertStatus(403)
    assert.lengthOf(await BillingAccount.query().where('company_id', company.id), 0)
  })

  test('the same page for a second click, a new one for another plan', async ({ assert }) => {
    const { company } = await createCompany()
    const first = await startCheckout(company, 'small')
    assert.equal(await startCheckout(company, 'small'), first)
    const second = await startCheckout(company, 'big')
    assert.notEqual(second, first)
    const old = await mock().readCheckout(first.split('/').pop()!)
    assert.equal(old.status, 'expired')
  })

  test('nobody buys a second plan, also before we have heard of the first', async ({ assert }) => {
    const { company } = await createCompany()
    await startCheckout(company, 'small')
    const { checkoutId } = await accountOf(company)
    // Paid, and the event is lost.
    await mock().act(checkoutId!, 'pay')
    await assert.rejects(() => startCheckout(company, 'big'), /has a plan already/)
    assert.equal(await limitOf(company), 3)
  })

  test('a bank debit waits until the money is certain', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await startCheckout(company, 'small')
    const { checkoutId } = await accountOf(company)
    await send(mock(), await mock().act(checkoutId!, 'pay_later'))
    assert.equal(await limitOf(company), 1)
    assert.isTrue(await shownOn(client, owner, 'waiting'))
    await assert.rejects(() => startCheckout(company, 'big'), /has just chosen a plan/)
    await happens(mock(), company, 'confirm')
    assert.equal(await limitOf(company), 3)
  })

  test('says so when the provider does not answer', async ({ client, assert }) => {
    const { owner } = await createCompany()
    mock().createCustomer = async () => {
      throw new PaymentProviderError('mock: down', false)
    }
    const response = await post(client, owner, '/employer/billing/checkout', { plan: 'small' })
    response.assertHeader('location', '/employer/billing')
    assert.equal(await timesChosen(), 0)
  })

  test('our own company needs none', async ({ assert }) => {
    const { company } = await createCompany()
    await Company.query().where('is_house', true).update({ is_house: false })
    await company.merge({ isHouse: true }).save()
    for (let i = 0; i < 4; i++) await createJob(company)
    const answer = await allowance(company.id, 'open_adverts')
    assert.deepEqual([answer.allowed, answer.limit], [true, null])
    assert.isNull(await countSearch(company.id, parseTalentSearch({ q: 'cook' })))
    await assert.rejects(() => startCheckout(company, 'small'), /no limits/)
  })
})

test.group('Plans: what the provider tells', (group) => {
  const mock = setup(group)

  test('the webhook wants a signature', async ({ client, assert }) => {
    const { company } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    const body = { id: 'evt', customerId }
    for (const signature of ['', `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`]) {
      const response = await client
        .post('/webhooks/billing/mock')
        .json(body)
        .header('mock-signature', signature)
      response.assertStatus(400)
    }
    const other = await client.post('/webhooks/billing/stripe').json(body)
    other.assertStatus(404)
    assert.lengthOf(await db.from('billing_events').where('event_id', 'evt'), 0)
  })

  test('over HTTP it is stored, and the work waits for a worker', async ({ client, assert }) => {
    const { company } = await createCompany()
    await startCheckout(company, 'small')
    const { checkoutId } = await accountOf(company)
    const { body, headers } = await mock().act(checkoutId!, 'pay')
    const response = await client
      .post('/webhooks/billing/mock')
      .type('application/json')
      .header('mock-signature', headers['mock-signature'])
      .json(JSON.parse(body))
    response.assertStatus(200)
    assert.equal(await limitOf(company), 1)
    await drainJobs()
    assert.equal(await limitOf(company), 3)
  })

  test('the same event again changes nothing', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    const event = await mock().act(customerId!, 'fail')
    await send(mock(), event)
    const { syncCount } = await accountOf(company)
    for (let i = 0; i < 3; i++) await send(mock(), event)
    assert.equal(await fieldOf(company, 'syncCount'), syncCount)
    assert.lengthOf(await db.from('billing_events').where('customer_id', customerId!), 2)
  })

  test('sent twice before a worker comes, it is one job', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    const { body, headers } = await mock().act(customerId!, 'fail')
    await receiveBillingWebhook(mock(), body, headers)
    await receiveBillingWebhook(mock(), body, headers)
    const results = await drainJobs()
    assert.lengthOf(
      results.filter(({ kind }) => kind === 'billing_event'),
      1
    )
  })

  test('an old event that comes last cannot bring an old state back', async ({ assert }) => {
    const { company } = await subscribed(mock(), 'big')
    const { customerId } = await accountOf(company)
    const smaller = await mock().changePrice(customerId!, 'mock_price_small')
    const ended = await mock().act(customerId!, 'end')
    await send(mock(), ended)
    assert.equal(await fieldOf(company, 'status'), 'canceled')
    await send(mock(), smaller)
    assert.equal(await fieldOf(company, 'status'), 'canceled')
    assert.equal(await limitOf(company), 1)
  })

  test('an answer that got old while it was on its way is not written down', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const account = await accountOf(company)
    const read = mock().readCustomer.bind(mock())
    let first = true
    mock().readCustomer = async (id) => {
      const state = await read(id)
      if (first) {
        first = false
        await mock().act(id, 'end')
        await syncAccount(account.id, billing()!)
      }
      return state
    }
    await syncAccount(account.id, billing()!)
    assert.equal(await fieldOf(company, 'status'), 'canceled')
  })

  test('events about somebody else are left alone', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const before = await accountOf(company)
    const results = await send(mock(), mock().webhook('somebody_else', randomUUID()))
    assert.lengthOf(results, 1)
    assert.equal(await fieldOf(company, 'syncCount'), before.syncCount)
    assert.lengthOf(await db.from('billing_events').whereNull('processed_at'), 0)
  })

  test('a lost event is found, also when the provider was down for a while', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const { id, customerId } = await accountOf(company)
    await mock().act(customerId!, 'end')
    await keepPlansRight()
    assert.equal(await fieldOf(company, 'status'), 'active', 'asked a moment ago')

    const read = mock().readCustomer
    mock().readCustomer = async () => {
      throw new PaymentProviderError('mock: down', false)
    }
    await db
      .from('billing_accounts')
      .where('id', id)
      .update({ asked_at: DateTime.now().minus({ days: 2 }).toJSDate() })
    await keepPlansRight()
    assert.equal(await fieldOf(company, 'status'), 'active', 'nothing is taken away for that')
    mock().readCustomer = read
    await keepPlansRight(DateTime.now().plus({ hours: 25 }))
    assert.equal(await fieldOf(company, 'status'), 'canceled')
  })

  test('a payment whose event is lost is found within the hour', async ({ assert }) => {
    const { company } = await createCompany()
    await startCheckout(company, 'small')
    const { checkoutId } = await accountOf(company)
    await mock().act(checkoutId!, 'pay')
    await keepPlansRight(DateTime.now().plus({ minutes: 31 }))
    assert.equal(await limitOf(company), 3)
  })

  test('an event whose job has given up is tried again', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    const { body, headers } = await mock().act(customerId!, 'end')
    await receiveBillingWebhook(mock(), body, headers)
    await db.from('background_jobs').where('kind', 'billing_event').delete()
    await db
      .from('billing_events')
      .whereNull('processed_at')
      .update({ received_at: DateTime.now().minus({ hours: 7 }).toJSDate() })
    await keepPlansRight()
    await drainJobs()
    assert.equal(await fieldOf(company, 'status'), 'canceled')
  })
})

test.group('Plans: a payment fails, a plan ends', (group) => {
  const mock = setup(group)

  test('everything stays for the time of grace, and then the free limits count', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await subscribed(mock())
    await happens(mock(), company, 'fail')
    assert.equal(await limitOf(company), 3)
    const props = await page(client, owner)
    assert.equal(props.standing, 'grace')
    assert.equal(props.plan, 'Small')
    assert.isNotNull(props.graceEndsAt)

    // The provider gives up trying: the time still counts from the first failure.
    const since = (await fieldOf(company, 'unpaidSince'))!
    await happens(mock(), company, 'give_up')
    assert.equal((await fieldOf(company, 'unpaidSince'))!.toMillis(), since.toMillis())

    await db
      .from('billing_accounts')
      .where('company_id', company.id)
      .update({ unpaid_since: DateTime.now().minus({ days: 14, minutes: 1 }).toJSDate() })
    const late = await page(client, owner)
    assert.deepEqual([late.standing, late.plan, late.bought], ['lapsed', 'Free', 'Small'])
    assert.equal(await limitOf(company), 1)

    await happens(mock(), company, 'settle')
    assert.equal(await limitOf(company), 3)
    assert.isNull(await fieldOf(company, 'unpaidSince'))
  })

  test('the owners hear of it once, and members do not', async () => {
    const { company, owner } = await subscribed(mock())
    await addMember(company)
    const { mails } = mail.fake()
    await happens(mock(), company, 'fail')
    await happens(mock(), company, 'give_up')
    mails.assertQueuedCount(BillingNotification, 1)
    mails.assertQueued(BillingNotification, ({ message }) => {
      message.assertTo(owner.email)
      message.assertSubject(`The payment for the plan of ${company.name} has failed`)
      message.assertTextIncludes('Until')
      return true
    })
  })

  test('a mail about something that is over is not sent', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    const { body, headers } = await mock().act(customerId!, 'fail')
    await receiveBillingWebhook(mock(), body, headers)
    const message = await BillingNotification.about(company.id, 'payment_failed')
    assert.isNull(message, 'not known yet')
    await drainJobs()
    assert.isNotNull(await BillingNotification.about(company.id, 'payment_failed'))
    await happens(mock(), company, 'settle')
    assert.isNull(await BillingNotification.about(company.id, 'payment_failed'))
    assert.isNull(await BillingNotification.about(company.id, 'ended'))
  })

  test('a cancelled plan goes on to the end of what is paid for', async ({ client, assert }) => {
    const { company, owner } = await subscribed(mock())
    await happens(mock(), company, 'cancel')
    assert.equal(await limitOf(company), 3)
    assert.isNotNull(await shownOn(client, owner, 'endsAt'))
    await happens(mock(), company, 'keep')
    assert.isNull(await shownOn(client, owner, 'endsAt'))

    await happens(mock(), company, 'cancel')
    const { mails } = mail.fake()
    // The time is over.
    await happens(mock(), company, 'renew')
    assert.equal(await limitOf(company), 1)
    mails.assertQueued(BillingNotification, ({ message }) =>
      message.hasSubject(`The plan of ${company.name} has ended`)
    )

    // And can be bought again, for the same customer.
    const { customerId } = await accountOf(company)
    await buy(mock(), company, 'big')
    assert.equal(await fieldOf(company, 'customerId'), customerId)
    assert.isNull(await limitOf(company))
  })

  test('a paused plan counts as none until it goes on', async ({ assert }) => {
    const { company } = await subscribed(mock())
    await happens(mock(), company, 'pause')
    assert.equal(await limitOf(company), 1)
    await happens(mock(), company, 'resume')
    assert.equal(await limitOf(company), 3)
  })

  test('a customer deleted at the provider has no plan and can start again', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    await happens(mock(), company, 'delete')
    const account = await accountOf(company)
    assert.equal(account.status, 'canceled')
    assert.isNull(account.customerId)
    assert.equal(await limitOf(company), 1)
    await buy(mock(), company)
    assert.notEqual(await fieldOf(company, 'customerId'), customerId)
    assert.equal(await limitOf(company), 3)
  })

  test('deleted while we have not heard of it, a new checkout still works', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    await mock().act(customerId!, 'delete')
    await buy(mock(), company)
    assert.equal(await limitOf(company), 3)
  })

  test('a price nobody knows any more keeps the plan it was', async ({ assert }) => {
    const { company } = await subscribed(mock(), 'big')
    const { customerId } = await accountOf(company)
    await send(mock(), await mock().changePrice(customerId!, 'mock_price_of_old'))
    assert.equal(await fieldOf(company, 'plan'), 'big')
    assert.isNull(await limitOf(company))
  })
})

test.group('Plans: at the limit', (group) => {
  const mock = setup(group)

  test('a smaller plan closes no advert, and only a new one is refused', async ({
    client,
    assert,
  }) => {
    const { company, owner } = await subscribed(mock(), 'big')
    const open = []
    for (let i = 0; i < 5; i++) open.push(await createJob(company))
    const { customerId } = await accountOf(company)
    await send(mock(), await mock().changePrice(customerId!, 'mock_price_small'))

    for (const job of open) {
      await job.refresh()
      assert.equal(job.status, 'published')
      const shown = await client.get(job.path)
      shown.assertStatus(200)
    }
    const props = await page(client, owner)
    assert.deepInclude(props.usage[0], { what: 'open_adverts', used: 5, limit: 3 })
    assert.include(props.usage[0].why, 'Close 3')

    const draft = await createJob(company, { status: 'draft' })
    const response = await post(client, owner, `/employer/jobs/${draft.id}/publish`)
    response.assertStatus(302)
    await draft.refresh()
    assert.equal(draft.status, 'draft')

    // Changing an open one and closing go on, and make room in the end.
    for (const job of open.slice(0, 3)) await post(client, owner, `/employer/jobs/${job.id}/close`)
    await post(client, owner, `/employer/jobs/${draft.id}/publish`)
    await draft.refresh()
    assert.equal(draft.status, 'published')
  })

  test('opening an advert again counts like a new one', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await createJob(company)
    const closed = await createJob(company, { status: 'closed' })
    await post(client, owner, `/employer/jobs/${closed.id}/reopen`)
    await closed.refresh()
    assert.equal(closed.status, 'closed')
  })

  test('adverts that have run out take no place, hidden ones do', async ({ assert }) => {
    const { company } = await createCompany()
    await createJob(company, { expiresAt: DateTime.now().minus({ hours: 1 }) })
    await createJob(company, { status: 'draft' })
    assert.equal(await usedOf(company.id, 'open_adverts'), 0)
    const hidden = await createJob(company)
    await Job.query().where('id', hidden.id).update({ hidden_at: new Date() })
    assert.equal(await usedOf(company.id, 'open_adverts'), 1)
  })

  test('no more interviews go out, and those that did go on', async ({ client, assert }) => {
    fakeLlm()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await withGuide(job)
    const first = await applicant(job)
    const { interview } = await invite(first, owner)
    await invite(await applicant(job), owner)
    await assert.rejects(
      async () => invite(await applicant(job), owner),
      /can send out 2 interviews a month/
    )
    const { why } = await allowance(company.id, 'interviews')
    assert.include(why!, 'Interviews that were sent out go on')

    const invited = await client
      .get(`/interviews/${interview.id}`)
      .withInertia()
      .loginAs(await first.related('candidate').query().firstOrFail())
    invited.assertStatus(200)
    assert.isNull((invited.inertiaProps as any).interview.block ?? null)

    // The same person again is no new one.
    await interview.merge({ expiresAt: DateTime.now().minus({ days: 1 }) }).save()
    await invite(first, owner)
    await interview.refresh()
    assert.isTrue(interview.expiresAt > DateTime.now())
  })

  test('last month and other companies do not count', async ({ assert }) => {
    fakeLlm()
    const { company, owner } = await createCompany()
    const other = await createCompany()
    for (const [who, by] of [
      [company, owner],
      [other.company, other.owner],
    ] as const) {
      const job = await createJob(who)
      await withGuide(job)
      await invite(await applicant(job), by)
      if (who === company) {
        await Interview.query().update({
          created_at: DateTime.utc().startOf('month').minus({ minutes: 1 }).toJSDate(),
        })
      }
    }
    assert.equal(await usedOf(company.id, 'interviews'), 0)
    assert.equal(await usedOf(other.company.id, 'interviews'), 1)
  })

  test('an advert that invites everybody stops, and the owners hear of it once', async ({
    assert,
  }) => {
    fakeLlm()
    const { company } = await createCompany()
    const job = await createJob(company)
    await withGuide(job, true)
    const { mails } = mail.fake()
    const results = []
    for (let i = 0; i < 4; i++) results.push(await inviteOnApplying(await applicant(job)))
    assert.deepEqual(results, [true, true, false, false])
    await drainJobs()
    const about = mails.queued((one) => one instanceof BillingNotification)
    assert.lengthOf(about, 1)
  })

  test('an interview promised in the pool counts and is kept', async ({ client, assert }) => {
    fakeLlm()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    await withGuide(job)
    const talents = []
    for (let i = 0; i < 3; i++) {
      const user = await createUser()
      await addSkill(user.id, { name: 'TypeScript', years: 6 })
      await switchOn(user)
      const { publicId } = await TalentProfile.findOrFail(user.id)
      talents.push({ user, publicId })
    }
    const ask = (publicId: string, kind = 'interview') =>
      post(client, owner, `/employer/talent/${publicId}/requests`, {
        jobId: job.id,
        kind,
        message: 'Your work is close to what we do.',
      })
    await ask(talents[0].publicId)
    await ask(talents[1].publicId)
    assert.equal(await usedOf(company.id, 'interviews'), 2)
    await ask(talents[2].publicId)
    assert.lengthOf(await ContactRequest.query().where('company_id', company.id), 2)
    // Asking without an interview is not limited.
    await ask(talents[2].publicId, 'talk')
    assert.lengthOf(await ContactRequest.query().where('company_id', company.id), 3)

    const { id } = await ContactRequest.findByOrFail('candidate_id', talents[0].user.id)
    await post(client, talents[0].user, `/contact-requests/${id}/accept`)
    assert.lengthOf(await Interview.query(), 1)
    assert.equal(await usedOf(company.id, 'interviews'), 2)
  })

  test('the same search counts once, whatever page and order', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    await createJob(company)
    const search = (query: string) => page(client, owner, `/employer/talent${query}`)
    await search('')
    await search('?q=Cook')
    await search('?q=cook&page=2')
    await search('?q=cook&skills=TypeScript')
    assert.equal(await usedOf(company.id, 'talent_searches'), 2)

    const refused = await search('?q=waiter')
    assert.include(refused.refusal, 'can make 2 different searches')
    assert.deepEqual(refused.candidates, [])
    for (const query of ['?q=cook', '']) {
      const { refusal } = await search(query)
      assert.isUndefined(refusal)
    }

    const rows = await db.from('talent_search_uses').where('company_id', company.id)
    assert.notInclude(JSON.stringify(rows).toLowerCase(), 'cook')
  })
})

test.group('Plans: nobody is left', (group) => {
  const mock = setup(group)

  test('the last account is deleted: the plan ends and the customer goes', async ({ assert }) => {
    const { company, owner } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    await deleteAccount(owner)
    assert.isNotNull(await fieldOf(company, 'closingAt'))
    const { mails } = mail.fake()
    await drainJobs()
    const customer = await mock().read('customer', customerId!)
    assert.isTrue(customer.gone)
    assert.equal(customer.subscriptions[0].status, 'canceled')
    const account = await accountOf(company)
    assert.deepEqual(
      [account.status, account.customerId, account.closingAt],
      ['canceled', null, null]
    )
    mails.assertNotQueued(BillingNotification)
  })

  test('the last one leaves', async ({ client, assert }) => {
    const { company, owner } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    await post(client, owner, '/employer/company/leave')
    assert.lengthOf(await CompanyMember.query().where('company_id', company.id), 0)
    await drainJobs()
    assert.isTrue(await isGone(mock(), customerId!))
  })

  test('with somebody left it goes on', async ({ assert }) => {
    const { company, owner } = await subscribed(mock())
    await addMember(company, 'owner')
    await deleteAccount(owner)
    await drainJobs()
    assert.equal(await fieldOf(company, 'status'), 'active')
  })

  test('a page to pay that is still open is closed too', async ({ assert }) => {
    const { company, owner } = await createCompany()
    const url = await startCheckout(company, 'small')
    await deleteAccount(owner)
    await drainJobs()
    const { status } = await mock().readCheckout(url.split('/').pop()!)
    assert.equal(status, 'expired')
  })

  test('the provider is down: it is tried until it works', async ({ assert }) => {
    const { company, owner } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    const close = mock().closeCustomer
    mock().closeCustomer = async () => {
      throw new PaymentProviderError('mock: down', false)
    }
    await deleteAccount(owner)
    await drainJobs()
    assert.isNotNull(await fieldOf(company, 'closingAt'))
    // The job has given up; the scheduler finds it.
    await db.from('background_jobs').delete()
    mock().closeCustomer = close
    await keepPlansRight()
    await drainJobs()
    assert.isTrue(await isGone(mock(), customerId!))
  })

  test('a company without people that nobody closed is found', async ({ assert }) => {
    const { company } = await subscribed(mock())
    const { customerId } = await accountOf(company)
    await CompanyMember.query().where('company_id', company.id).delete()
    await keepPlansRight()
    await drainJobs()
    assert.isTrue(await isGone(mock(), customerId!))
  })
})

test.group('Plans: the pages of the mock', (group) => {
  setup(group)

  test('from the button to the plan and to another one', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const start = await post(client, owner, '/employer/billing/checkout', { plan: 'small' })
    const url = start.header('location')!
    const paid = await post(client, owner, url, { action: 'pay' })
    paid.assertHeader('location', '/employer/billing?paid=1')
    await drainJobs()
    assert.equal(await limitOf(company), 3)

    const portal = await post(client, owner, '/employer/billing/portal')
    const customer = portal.header('location')!
    const shown = await page(client, owner, customer)
    assert.deepEqual(shown.others, [{ key: 'big', name: 'Big' }])
    await post(client, owner, customer, { plan: 'big' })
    await drainJobs()
    assert.isNull(await limitOf(company))
  })
})

/**
 * Clicks at once need connections of their own, so these tests commit and
 * clean up after themselves.
 */
test.group('Plans: at the same time', (group) => {
  const companies: Company[] = []
  const users: User[] = []
  let mock: MockBilling
  group.each.setup(() => {
    const used = useMockBilling()
    mock = used.mock
    mail.fake()
    return async () => {
      mail.restore()
      used.restore()
      await db.from('background_jobs').whereLike('kind', 'billing%').delete()
      await db.from('billing_events').delete()
      await db.from('billing_mock_objects').delete()
      await removeCommitted(companies, users)
    }
  })

  test('two adverts and one place', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    companies.push(company)
    users.push(owner)
    const drafts = []
    for (let i = 0; i < 4; i++) drafts.push(await createJob(company, { status: 'draft' }))
    await Promise.all(drafts.map(({ id }) => post(client, owner, `/employer/jobs/${id}/publish`)))
    const open = await Job.query().where({ company_id: company.id, status: 'published' })
    assert.lengthOf(open, 1)
  })

  test('four interviews and two places', async ({ assert }) => {
    fakeLlm()
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    companies.push(company)
    users.push(owner)
    await withGuide(job)
    const applications = []
    for (let i = 0; i < 4; i++) applications.push(await applicant(job))
    for (const one of applications) users.push(await one.related('candidate').query().firstOrFail())
    const results = await Promise.allSettled(applications.map((one) => invite(one, owner)))
    assert.lengthOf(
      results.filter(({ status }) => status === 'fulfilled'),
      2
    )
  })

  test('four searches and two places', async ({ assert }) => {
    const { company, owner } = await createCompany()
    companies.push(company)
    users.push(owner)
    const words = ['one', 'two', 'three', 'four', 'one']
    const answers = await Promise.all(
      words.map((q) => countSearch(company.id, parseTalentSearch({ q })))
    )
    assert.lengthOf(await db.from('talent_search_uses').where('company_id', company.id), 2)
    assert.isAtLeast(answers.filter((why) => why !== null).length, 2)
  })

  test('two clicks on a plan open one page', async ({ assert }) => {
    const { company, owner } = await createCompany()
    companies.push(company)
    users.push(owner)
    const urls = await Promise.all([1, 2, 3].map(() => startCheckout(company, 'small')))
    assert.lengthOf([...new Set(urls)], 1)
    const { checkoutId } = await accountOf(company)
    const event = await mock.act(checkoutId!, 'pay')
    await Promise.all([1, 2, 3].map(() => receiveBillingWebhook(mock, event.body, event.headers)))
    assert.lengthOf(await db.from('billing_events'), 1)
    assert.lengthOf(await db.from('background_jobs').where('kind', 'billing_event'), 1)
  })
})
