import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import Application from '#models/application'
import AuditLog from '#models/audit_log'
import CandidateProfile from '#models/candidate_profile'
import type Company from '#models/company'
import ContactRequest from '#models/contact_request'
import type Job from '#models/job'
import Referral from '#models/referral'
import ReferralLink from '#models/referral_link'
import ReferralOffer from '#models/referral_offer'
import Tag from '#models/tag'
import type User from '#models/user'
import ReferralConfirmNotification from '#mails/referral_confirm_notification'
import { LINKS_PER_ACCOUNT, VISIT_DAYS, type Visit } from '#domain/referrals'
import { makeSnapshot } from '#domain/profile'
import { deleteAccount } from '#services/account_deletion'
import { moveApplication } from '#services/pipeline_service'
import { addSkill, loadStructuredProfile } from '#services/profile_service'
import { REFERRAL_COOKIE } from '#services/referral_cookie'
import { askAboutRewards, createLink, referralAfterMove } from '#services/referral_service'
import { switchOn } from '#services/talent_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
} from '#tests/helpers'

const cvFile = app.makePath('tests/fixtures', 'cv.pdf')

const offer = (job: Job, amount = 500, stayDays = 90) =>
  ReferralOffer.updateOrCreate({ jobId: job.id }, { amount, currency: 'EUR', stayDays })

/** An advert with a reward, and somebody with a link to it. */
async function createReferring() {
  const { company, owner } = await createCompany({ name: 'Refco' })
  const job = await createJob(company, { title: 'Baker' })
  await offer(job)
  const referrer = await createUser({ fullName: 'Rita Referrer' })
  const link = await createLink(referrer, job)
  return { company, owner, job, referrer, link }
}

/** A browser: the referral cookie goes from one answer into the next request. */
function browser(client: ApiClient, user?: User) {
  let cookie: Visit[] | null = null
  const send = async (method: 'get' | 'post', url: string, prepare = (request: any) => request) => {
    let request: any = client[method](url).redirects(0)
    if (method === 'post') request = request.withCsrfToken()
    if (user) request = request.loginAs(user)
    if (cookie) request = request.withCookie(REFERRAL_COOKIE, cookie)
    const response = await prepare(request)
    const set = response.cookie(REFERRAL_COOKIE)
    if (set) cookie = Array.isArray(set.value) ? set.value : null
    return response
  }
  const self = {
    get cookie() {
      return cookie
    },
    set cookie(value) {
      cookie = value
    },
    signIn(as: User) {
      user = as
      return self
    },
    open: (job: Job, link: ReferralLink) => send('get', `${job.path}/r/${link.code}`),
    post: (url: string) => send('post', url),
    async page(url: string) {
      const response = await send('get', url, (request) => request.withInertia())
      response.assertStatus(200)
      return response.inertiaProps as Record<string, any>
    },
    /** Whether the advert says that they came through a link. */
    async arrived(job: Job): Promise<boolean> {
      const { referral } = await self.page(job.path)
      return referral.arrived
    },
    /** Why the form says that the link does not count. */
    async problem(job: Job): Promise<string | null> {
      const { referral } = await self.page(`${job.path}/apply`)
      return referral.problem
    },
    async apply(job: Job, referral: string | null = 'true') {
      const response = await send('post', `${job.path}/apply`, (request) => {
        if (referral !== null) request.field('referral', referral)
        return request.file('cv', cvFile)
      })
      response.assertHeader('location', '/applications')
      return Application.query()
        .where('job_id', job.id)
        .where('candidate_id', user!.id)
        .firstOrFail()
    },
  }
  return self
}

const referralOf = (application: Application) =>
  Referral.findBy('applicationId', application.id) as Promise<Referral | null>

const post = (client: ApiClient, user: User, url: string, body = {}) =>
  client.post(url).json(body).withCsrfToken().loginAs(user).redirects(0)

async function props(client: ApiClient, user: User, url: string) {
  const response = await client.get(url).withInertia().loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps as Record<string, any>
}

async function prop(client: ApiClient, user: User, url: string, name: string) {
  const all = await props(client, user, url)
  return all[name]
}

/** What the one who referred sees of their only link. */
async function seen(client: ApiClient, referrer: User) {
  const { links } = await props(client, referrer, '/referrals')
  return { applied: links[0].applied, rewards: links[0].rewards.map((line: any) => line.status) }
}

async function seenRewards(client: ApiClient, referrer: User) {
  const { rewards } = await seen(client, referrer)
  return rewards
}

/** What the public page of an advert says about referrals to this reader. */
function onAdvert(client: ApiClient, user: User, job: Job) {
  return prop(client, user, job.path, 'referral')
}

/** The list of the company. */
function rewardList(client: ApiClient, member: User) {
  return prop(client, member, '/employer/referrals', 'rewards')
}

async function hire(application: Application, actor: User, company: Company) {
  await moveApplication(application, 'offer', actor, company)
  await moveApplication(application, 'hired', actor, company)
}

/** Somebody hired through a link whose time is over. */
async function createHired(client: ApiClient, days = 91) {
  const referring = await createReferring()
  const candidate = await createUser({ fullName: 'Ana Pop' })
  const visitor = browser(client, candidate)
  await visitor.open(referring.job, referring.link)
  const application = await visitor.apply(referring.job)
  await hire(application, referring.owner, referring.company)
  const referral = (await referralOf(application))!
  const hiredAt = DateTime.now().minus({ days })
  await referral.merge({ hiredAt, confirmFrom: hiredAt.plus({ days: 90 }) }).save()
  return { ...referring, candidate, application, referral }
}

function setup(group: any) {
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    mail.fake()
    return async () => {
      mail.restore()
      await rollback()
    }
  })
}

test.group('Referrals: the reward of an advert', (group) => {
  setup(group)

  test('there is none until the company sets one', async ({ client, assert }) => {
    const { company } = await createCompany()
    const job = await createJob(company)
    const member = await addMember(company)
    const reader = await createUser()
    assert.isNull(await onAdvert(client, reader, job))

    const url = `/employer/jobs/${job.id}/referral`
    const terms = { amount: 750, currency: 'GBP', stayDays: 60 }
    const saved = await client.put(url).json(terms).withCsrfToken().loginAs(member).redirects(0)
    saved.assertHeader('location', url)
    assert.deepEqual(await prop(client, member, url, 'offer'), terms)

    const { referral } = await props(client, reader, job.path)
    assert.deepEqual(referral, { reward: terms, link: null, next: null, arrived: false })
    // The team is not offered links to its own adverts.
    assert.isNull(await onAdvert(client, member, job))
    const log = await AuditLog.findByOrFail('action', 'referral.offer')
    assert.equal(log.companyId, company.id)

    await client.delete(url).withCsrfToken().loginAs(member).redirects(0)
    assert.isNull(await onAdvert(client, reader, job))
  })

  test('nonsense and other companies are refused', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const { owner: stranger } = await createCompany()
    const job = await createJob(company)
    const url = `/employer/jobs/${job.id}/referral`
    const put = (user: User, body: object) =>
      client.put(url).json(body).withCsrfToken().loginAs(user).redirects(0)
    const good = { amount: 500, currency: 'EUR', stayDays: 90 }
    for (const bad of [{ amount: 0 }, { amount: 9.5 }, { stayDays: 0 }, { currency: 'XXX' }]) {
      await put(owner, { ...good, ...bad })
    }
    assert.isNull(await ReferralOffer.find(job.id))
    const refused = await put(stranger, good)
    refused.assertStatus(404)
    const read = await client.get(url).loginAs(stranger)
    read.assertStatus(404)
    const removed = await client.delete(url).withCsrfToken().loginAs(stranger)
    removed.assertStatus(404)
  })

  test('a copy of the advert starts without one', async ({ client, assert }) => {
    const { owner, job } = await createReferring()
    const response = await post(client, owner, `/employer/jobs/${job.id}/duplicate`)
    const copy = Number(/jobs\/(\d+)\/edit/.exec(response.header('location')!)![1])
    assert.notEqual(copy, job.id)
    assert.isNull(await ReferralOffer.find(copy))
    assert.isNotNull(await ReferralOffer.find(job.id))
  })
})

test.group('Referrals: links', (group) => {
  setup(group)

  test('one per person and advert, and it does not say whose it is', async ({ client, assert }) => {
    const { job, referrer, link } = await createReferring()
    assert.match(link.code, /^[0-9a-f]{24}$/)
    await post(client, referrer, `${job.path}/referral`)
    assert.lengthOf(await ReferralLink.query().where('user_id', referrer.id), 1)
    const own = await onAdvert(client, referrer, job)
    assert.isTrue(own.link.endsWith(`${job.path}/r/${link.code}`))

    const visitor = browser(client)
    const opened = await visitor.open(job, link)
    opened.assertHeader('location', job.path)
    const page = await visitor.page(job.path)
    assert.isTrue(page.referral.arrived)
    assert.isNull(page.referral.link)
    assert.equal(page.referral.next, 'sign_in')
    assert.notInclude(JSON.stringify([page, opened.headers()]), 'Rita')
  })

  test('needs an account with a confirmed address', async ({ client, assert }) => {
    const { job } = await createReferring()
    const nobody = await client.post(`${job.path}/referral`).withCsrfToken().redirects(0)
    assert.include(nobody.header('location'), '/login')
    const fresh = await createUser({ verified: false })
    const unconfirmed = await post(client, fresh, `${job.path}/referral`)
    unconfirmed.assertHeader('location', '/verify-email')
    assert.lengthOf(await ReferralLink.all(), 1)
  })

  test('not for the team, nor for admins on adverts of the house', async ({ client, assert }) => {
    const { company, owner, job } = await createReferring()
    const admin = await createUser({ role: 'admin' })
    await post(client, owner, `${job.path}/referral`)
    assert.isNull(await ReferralLink.findBy('user_id', owner.id))
    // An admin is a stranger to any other company.
    await post(client, admin, `${job.path}/referral`)
    assert.isNotNull(await ReferralLink.findBy('user_id', admin.id))

    await ReferralLink.query().where('user_id', admin.id).delete()
    await company.merge({ isHouse: true }).save()
    await post(client, admin, `${job.path}/referral`)
    assert.isNull(await ReferralLink.findBy('user_id', admin.id))
  })

  test('only so many open adverts at a time', async ({ client, assert }) => {
    const { company, job, referrer } = await createReferring()
    const jobs: Job[] = []
    for (let i = 1; i < LINKS_PER_ACCOUNT; i++) {
      const other = await createJob(company)
      await offer(other)
      await createLink(referrer, other)
      jobs.push(other)
    }
    const next = await createJob(company)
    await offer(next)
    await post(client, referrer, `${next.path}/referral`)
    assert.isNull(await ReferralLink.findBy('job_id', next.id))
    // The one there is can still be asked for, and an advert that ends makes room.
    await assert.doesNotReject(() => createLink(referrer, job))
    await jobs[0].merge({ status: 'closed' }).save()
    await post(client, referrer, `${next.path}/referral`)
    assert.isNotNull(await ReferralLink.findBy('job_id', next.id))
  })

  test('closed, hidden and suspended adverts take no new links or visits', async ({
    client,
    assert,
  }) => {
    const { company, job, link } = await createReferring()
    const other = await createUser()
    const tries = async () => {
      const made = await post(client, other, `${job.path}/referral`)
      made.assertStatus(404)
      const visitor = browser(client)
      const opened = await visitor.open(job, link)
      opened.assertHeader('location', job.path)
      assert.isNull(visitor.cookie)
    }
    await job.merge({ status: 'closed' }).save()
    await tries()
    await job.merge({ status: 'published', hiddenAt: DateTime.now() }).save()
    await tries()
    await job.merge({ hiddenAt: null }).save()
    await company.merge({ suspendedAt: DateTime.now() }).save()
    await tries()
    await company.merge({ suspendedAt: null }).save()
    const visitor = browser(client)
    await visitor.open(job, link)
    assert.lengthOf(visitor.cookie!, 1)
  })

  test('a wrong code, or one for another advert, just leads to the advert', async ({
    client,
    assert,
  }) => {
    const { company, job, link } = await createReferring()
    const other = await createJob(company)
    await offer(other)
    const visitor = browser(client)
    const wrong = await client.get(`${job.path}/r/${'0'.repeat(24)}`).redirects(0)
    wrong.assertStatus(302)
    wrong.assertHeader('location', job.path)
    wrong.assertCookieMissing(REFERRAL_COOKIE)
    const elsewhere = await visitor.open(other, link)
    elsewhere.assertHeader('location', other.path)
    assert.isNull(visitor.cookie)
    const nowhere = await client.get(`/jobs/nothing/r/${link.code}`).redirects(0)
    nowhere.assertStatus(404)
  })
})

test.group('Referrals: from opening a link to applying', (group) => {
  setup(group)

  test('the first one who referred gets the credit, also after signing up', async ({
    client,
    assert,
  }) => {
    const { job, referrer, link } = await createReferring()
    const second = await createLink(await createUser(), job)
    const visitor = browser(client)
    const opened = await visitor.open(job, link)
    const cookie = opened.cookie(REFERRAL_COOKIE)!
    assert.isTrue(cookie.httpOnly)
    assert.equal(String(cookie.sameSite).toLowerCase(), 'lax')
    assert.approximately(cookie.maxAge!, VISIT_DAYS * 86_400, 5)
    await visitor.open(job, second)

    // Now they make an account and apply with it.
    visitor.signIn(await createUser())
    const form = await visitor.page(`${job.path}/apply`)
    assert.deepEqual(form.referral, {
      reward: { amount: 500, currency: 'EUR', stayDays: 90 },
      problem: null,
    })
    const application = await visitor.apply(job)
    const referral = await referralOf(application)
    assert.equal(referral!.linkId, link.id)
    assert.equal(referral!.status, 'applied')
    assert.isNull(visitor.cookie)
    assert.deepEqual(await seen(client, referrer), { applied: 1, rewards: [] })
  })

  test('opening a link leaves nothing in the database', async ({ client, assert }) => {
    const { job, link } = await createReferring()
    const tables = await db
      .from('information_schema.tables')
      .where({ table_schema: 'public', table_type: 'BASE TABLE' })
      .select('table_name')
    const count = async () => {
      const counts: Record<string, number> = {}
      for (const { table_name: name } of tables) {
        const row = await db.from(name).count('* as total').first()
        counts[name] = Number(row.total)
      }
      return counts
    }
    const before = await count()
    const visitor = browser(client)
    await visitor.open(job, link)
    await visitor.page(job.path)
    assert.deepEqual(await count(), before)
  })

  test('an old visit does not count, and a forged cookie is none', async ({ client, assert }) => {
    const { job, link } = await createReferring()
    const at = Math.floor(Date.now() / 1000)
    const visitor = browser(client, await createUser())
    visitor.cookie = [{ job: job.id, code: link.code, at: at - VISIT_DAYS * 86_400 - 60 }]
    assert.isNull(await referralOf(await visitor.apply(job)))

    const forger = await createUser()
    const visits = [{ job: job.id, code: link.code, at }]
    const forged = await client
      .get(`${job.path}/apply`)
      .withInertia()
      .withPlainCookie(REFERRAL_COOKIE, visits)
      .loginAs(forger)
    forged.assertStatus(200)
    assert.isNull((forged.inertiaProps as any).referral)
  })

  test('the applicant can leave it out, and has to have been told', async ({ client, assert }) => {
    const { owner, job, referrer, link } = await createReferring()
    for (const said of ['false', null]) {
      const visitor = browser(client, await createUser())
      await visitor.open(job, link)
      const application = await visitor.apply(job, said)
      assert.isNull(await referralOf(application))
      const page = await props(client, owner, `/employer/applications/${application.id}`)
      assert.isNull(page.referral)
    }
    assert.deepEqual(await seen(client, referrer), { applied: 0, rewards: [] })
  })

  test('the link can be forgotten on the advert', async ({ client, assert }) => {
    const { job, link } = await createReferring()
    const visitor = browser(client)
    await visitor.open(job, link)
    const response = await visitor.post(`${job.path}/referral/forget`)
    response.assertHeader('location', job.path)
    assert.isNull(visitor.cookie)
    assert.isFalse(await visitor.arrived(job))
  })

  test('a first link whose owner is gone makes room for the next', async ({ client, assert }) => {
    const { job, referrer, link } = await createReferring()
    const second = await createLink(await createUser(), job)
    const visitor = browser(client, await createUser())
    await visitor.open(job, link)
    await deleteAccount(referrer)
    await visitor.open(job, second)
    const referral = await referralOf(await visitor.apply(job))
    assert.equal(referral!.linkId, second.id)
  })

  test('the promise of the day they applied counts', async ({ client, assert }) => {
    const { job, referrer, link } = await createReferring()
    const early = browser(client, await createUser())
    const late = browser(client, await createUser())
    const none = browser(client, await createUser())
    for (const visitor of [early, late, none]) await visitor.open(job, link)

    const first = await early.apply(job)
    await offer(job, 100, 30)
    const second = await late.apply(job)
    await ReferralOffer.query().where('job_id', job.id).delete()
    const third = await none.apply(job)

    const terms = async (application: Application) => {
      const row = await referralOf(application)
      return row && [row.amount, row.stayDays]
    }
    assert.deepEqual(await terms(first), [500, 90])
    assert.deepEqual(await terms(second), [100, 30])
    assert.isNull(await terms(third))
    assert.deepEqual(await seen(client, referrer), { applied: 2, rewards: [] })
  })
})

test.group('Referrals: who gets no credit', (group) => {
  setup(group)

  test('for yourself, also with another account', async ({ client, assert }) => {
    const { job, referrer, link } = await createReferring()
    const own = browser(client, referrer)
    await own.open(job, link)
    assert.isNull(own.cookie)
    // Opened before signing in.
    const signedOut = browser(client)
    await signedOut.open(job, link)
    signedOut.signIn(referrer)
    assert.isFalse(await signedOut.arrived(job))
    assert.equal(await signedOut.problem(job), 'own')
    assert.isNull(await referralOf(await signedOut.apply(job)))

    const alias = await createUser({ email: referrer.email.replace('@', '+two@') })
    const samePhone = await createUser()
    await CandidateProfile.create({ userId: referrer.id, phone: '+31 6 1234 5678' })
    await CandidateProfile.create({ userId: samePhone.id, phone: '0612345678' })
    for (const account of [alias, samePhone]) {
      const visitor = browser(client, account)
      await visitor.open(job, link)
      assert.equal(await visitor.problem(job), 'own')
      assert.isNull(await referralOf(await visitor.apply(job)))
    }
  })

  test('for somebody who joined the company after making the link', async ({ client, assert }) => {
    const { company, job } = await createReferring()
    const colleague = await createUser({ role: 'employer' })
    const link = await createLink(colleague, job)
    await db.table('company_members').insert({
      company_id: company.id,
      user_id: colleague.id,
      role: 'recruiter',
      created_at: new Date(),
    })
    const visitor = browser(client, await createUser())
    await visitor.open(job, link)
    assert.equal(await visitor.problem(job), 'unusable')
    assert.isNull(await referralOf(await visitor.apply(job)))
  })

  test('for somebody who had applied to that company before', async ({ client, assert }) => {
    const { company, job, link } = await createReferring()
    const candidate = await createUser()
    await createApplication(await createJob(company, { status: 'closed' }), candidate, 'rejected')
    const visitor = browser(client, candidate)
    await visitor.open(job, link)
    assert.equal(await visitor.problem(job), 'known')
    assert.isNull(await referralOf(await visitor.apply(job)))

    // An application to somebody else is nobody's business here.
    const free = await createUser()
    const elsewhere = await createCompany()
    await createApplication(await createJob(elsewhere.company), free)
    const other = browser(client, free)
    await other.open(job, link)
    assert.isNotNull(await referralOf(await other.apply(job)))
  })

  test('for somebody the company had asked before, and it is not told so', async ({
    client,
    assert,
  }) => {
    const { company, owner, job, referrer, link } = await createReferring()
    const candidate = await createUser()
    await addSkill(candidate.id, { name: 'Baking' })
    await switchOn(candidate)
    await ContactRequest.create({
      candidateId: candidate.id,
      companyId: company.id,
      jobId: job.id,
      kind: 'apply',
      message: 'Would you like to apply?',
      status: 'pending',
      expiresAt: DateTime.now().plus({ days: 3 }),
    })
    const visitor = browser(client, candidate)
    await visitor.open(job, link)
    assert.equal(await visitor.problem(job), 'known')
    const application = await visitor.apply(job)
    assert.isNull(await referralOf(application))
    const page = await props(client, owner, `/employer/applications/${application.id}`)
    assert.isNull(page.referral)
    assert.isNull(page.invitation)
    assert.deepEqual(await seen(client, referrer), { applied: 0, rewards: [] })
  })

  test('a yes to an invitation is the invitation, whatever link was opened', async ({
    client,
    assert,
  }) => {
    const { company, job, link } = await createReferring()
    const candidate = await createUser()
    const visitor = browser(client, candidate)
    await visitor.open(job, link)
    const request = await ContactRequest.create({
      candidateId: candidate.id,
      companyId: company.id,
      jobId: job.id,
      kind: 'apply',
      message: 'Would you like to apply?',
      status: 'pending',
      expiresAt: DateTime.now().plus({ days: 3 }),
    })
    await client
      .post(`/contact-requests/${request.id}/accept`)
      .json({ referral: true })
      .withCookie(REFERRAL_COOKIE, visitor.cookie)
      .withCsrfToken()
      .loginAs(candidate)
      .redirects(0)
    const application = await Application.findByOrFail('candidate_id', candidate.id)
    assert.isNull(await referralOf(application))
    await request.refresh()
    assert.equal(request.applicationId, application.id)
  })

  test('an invitation after the application leaves the referral as it is', async ({
    client,
    assert,
  }) => {
    const { company, owner, job, link } = await createReferring()
    const candidate = await createUser()
    const visitor = browser(client, candidate)
    await visitor.open(job, link)
    const application = await visitor.apply(job)
    const request = await ContactRequest.create({
      candidateId: candidate.id,
      companyId: company.id,
      jobId: job.id,
      kind: 'apply',
      message: 'Would you like to apply?',
      status: 'pending',
      expiresAt: DateTime.now().plus({ days: 3 }),
    })
    await post(client, candidate, `/contact-requests/${request.id}/accept`)
    const page = await props(client, owner, `/employer/applications/${application.id}`)
    assert.equal(page.invitation.kind, 'apply')
    assert.equal(page.referral.by, 'Rita Referrer')
  })
})

test.group('Referrals: from hired to paid', (group) => {
  setup(group)

  test('waiting, due and paid, with what each side sees', async ({ client, assert }) => {
    const hired = await createHired(client)
    const { owner, referrer, candidate, application, referral } = hired
    assert.deepEqual(await seen(client, referrer), { applied: 1, rewards: ['waiting'] })

    const detail = await props(client, owner, `/employer/applications/${application.id}`)
    assert.deepEqual(detail.referral, {
      by: 'Rita Referrer',
      reward: { amount: 500, currency: 'EUR', stayDays: 90 },
      status: 'waiting',
    })
    const own = await props(client, candidate, `/applications/${application.id}`)
    assert.isTrue(own.referral.hired)
    assert.notInclude(JSON.stringify(own), 'Rita')

    assert.deepEqual(await prop(client, owner, '/employer', 'referrals'), {
      toConfirm: 1,
      toPay: 0,
    })
    const url = `/employer/referrals/${referral.id}`
    const early = await post(client, owner, `${url}/paid`)
    assert.isNotNull(early.flashMessage('error'))

    await post(client, owner, `${url}/answer`, { answer: 'stayed' })
    assert.deepEqual(await seenRewards(client, referrer), ['due'])
    await post(client, owner, `${url}/paid`)
    // A second click, and a late "left".
    await post(client, owner, `${url}/paid`)
    await post(client, owner, `${url}/answer`, { answer: 'left' })
    assert.deepEqual(await seenRewards(client, referrer), ['paid'])

    const rewards = await rewardList(client, owner)
    assert.lengthOf(rewards, 1)
    assert.equal(rewards[0].referrer.email, referrer.email)
    assert.equal(rewards[0].paidBy, owner.fullName)
    const log = await AuditLog.query().where('company_id', hired.company.id).orderBy('id')
    assert.deepEqual(
      log.map((row) => row.action),
      ['referral.stayed', 'referral.paid']
    )
    assert.notInclude(JSON.stringify(log.map((row) => row.meta)), 'Rita')
  })

  test('the one who referred learns no name, stage, date or rejection', async ({
    client,
    assert,
  }) => {
    const { company, owner, job, referrer, link } = await createReferring()
    const applications: Application[] = []
    for (const fullName of ['Ana Pop', 'Bela Kis', 'Cem Ak']) {
      const visitor = browser(client, await createUser({ fullName }))
      await visitor.open(job, link)
      applications.push(await visitor.apply(job))
    }
    const before = await props(client, referrer, '/referrals')
    await moveApplication(applications[0], 'rejected', owner, company)
    await moveApplication(applications[1], 'interview', owner, company)
    await applications[2].merge({ status: 'withdrawn' }).save()
    const after = await props(client, referrer, '/referrals')
    assert.deepEqual(after, before)
    assert.equal(after.links[0].applied, 3)
    assert.sameMembers(Object.keys(after.links[0]), [
      'title',
      'company',
      'path',
      'isOpen',
      'url',
      'reward',
      'applied',
      'rewards',
    ])

    await hire(applications[1], owner, company)
    const [row] = await prop(client, referrer, '/referrals', 'links')
    const [line] = row.rewards
    assert.sameMembers(Object.keys(line), ['status', 'reward', 'count'])
    const opened = await client
      .get(`/employer/applications/${applications[1].id}`)
      .loginAs(referrer)
    opened.assertStatus(403)
  })

  test('nothing is due before the time is over, but leaving can be said', async ({
    client,
    assert,
  }) => {
    const { owner, referrer, referral } = await createHired(client, 89)
    const url = `/employer/referrals/${referral.id}/answer`
    const early = await post(client, owner, url, { answer: 'stayed' })
    assert.isNotNull(early.flashMessage('error'))
    assert.deepEqual(await seenRewards(client, referrer), ['waiting'])
    await post(client, owner, url, { answer: 'left' })
    assert.deepEqual(await seenRewards(client, referrer), ['not_due'])
  })

  test('another company finds nothing', async ({ client, assert }) => {
    const { referral } = await createHired(client)
    const { owner: stranger } = await createCompany()
    const url = `/employer/referrals/${referral.id}`
    const answered = await post(client, stranger, `${url}/answer`, { answer: 'stayed' })
    answered.assertStatus(404)
    const paid = await post(client, stranger, `${url}/paid`)
    paid.assertStatus(404)
    assert.lengthOf(await rewardList(client, stranger), 0)
    assert.isNull(await prop(client, stranger, '/employer', 'referrals'))
    await referral.refresh()
    assert.equal(referral.status, 'waiting')
  })

  test('taking back "hired" takes the reward back, and hiring starts again', async ({
    client,
    assert,
  }) => {
    const { owner, referrer, application, referral } = await createHired(client)
    await post(client, owner, `/employer/referrals/${referral.id}/answer`, { answer: 'stayed' })
    // The pipeline has no such move today; whoever adds one gets this with it.
    await db.transaction((trx) => referralAfterMove(application.id, 'hired', 'reviewing', trx))
    await referral.refresh()
    assert.equal(referral.status, 'applied')
    assert.isNull(referral.hiredAt)
    assert.isNull(referral.answeredAt)
    assert.deepEqual(await seen(client, referrer), { applied: 1, rewards: [] })

    await db.transaction((trx) => referralAfterMove(application.id, 'offer', 'hired', trx))
    await referral.refresh()
    assert.equal(referral.status, 'waiting')
    assert.isTrue(referral.confirmFrom! > DateTime.now().plus({ days: 89 }))
  })

  test('a closed advert or a removed reward changes nothing for people hired', async ({
    client,
    assert,
  }) => {
    const { owner, job, referrer, referral } = await createHired(client)
    await job.merge({ status: 'closed', hiddenAt: DateTime.now() }).save()
    await ReferralOffer.query().where('job_id', job.id).delete()
    await post(client, owner, `/employer/referrals/${referral.id}/answer`, { answer: 'stayed' })
    const { links } = await props(client, referrer, '/referrals')
    assert.isFalse(links[0].isOpen)
    assert.isNull(links[0].path)
    assert.equal(links[0].rewards[0].reward.amount, 500)
    assert.equal(links[0].rewards[0].status, 'due')
  })
})

test.group('Referrals: asking when the time is over', (group) => {
  setup(group)

  test('the team is asked once, and not before', async ({ client, assert }) => {
    const { owner, company } = await createHired(client)
    const colleague = await addMember(company)
    const { mails } = mail.fake()
    assert.equal(await askAboutRewards(DateTime.now().minus({ days: 2 })), 0)
    assert.equal(await askAboutRewards(), 1)
    assert.equal(await askAboutRewards(), 0)
    assert.equal(await askAboutRewards(DateTime.now().plus({ years: 1 })), 0)
    mails.assertQueued(ReferralConfirmNotification, ({ message }) => {
      const { to, bcc } = message.toJSON().message as any
      assert.sameMembers([to[0], ...bcc].flat(), [owner.email, colleague.email])
      return true
    })
    mails.assertQueuedCount(1)
  })

  test('not while the company is suspended, but afterwards', async ({ client, assert }) => {
    const { company } = await createHired(client)
    await company.merge({ suspendedAt: DateTime.now() }).save()
    assert.equal(await askAboutRewards(), 0)
    await company.merge({ suspendedAt: null }).save()
    assert.equal(await askAboutRewards(), 1)
  })

  test('an answer that is faster than the email makes it pointless', async ({ client, assert }) => {
    const { owner, referral } = await createHired(client)
    mail.restore()
    await askAboutRewards()
    await post(client, owner, `/employer/referrals/${referral.id}/answer`, { answer: 'left' })
    const results = await drainJobs()
    assert.equal(results.at(-1)!.result, 'dropped')
    mail.fake()
  })
})

test.group('Referrals: deleted accounts', (group) => {
  setup(group)

  test('the one who referred: links and open rewards end', async ({ client, assert }) => {
    const { company, owner, job, referrer, referral, application, link } = await createHired(client)
    const other = browser(client, await createUser())
    await other.open(job, link)
    const undecided = await other.apply(job)
    await deleteAccount(referrer)

    assert.isNull(await ReferralLink.find(link.id))
    assert.isNull(await referralOf(undecided))
    await referral.refresh()
    assert.isNull(referral.linkId)
    assert.equal(referral.status, 'not_due')

    const rewards = await rewardList(client, owner)
    assert.isNull(rewards[0].referrer)
    const detail = await props(client, owner, `/employer/applications/${application.id}`)
    assert.isNull(detail.referral.by)
    assert.notInclude(JSON.stringify([rewards, detail]), 'Rita')
    await post(client, owner, `/employer/referrals/${referral.id}/answer`, { answer: 'stayed' })
    await referral.refresh()
    assert.equal(referral.status, 'not_due')
    assert.equal(await askAboutRewards(), 0)
    await hire(undecided, owner, company)
    assert.lengthOf(await rewardList(client, owner), 1)
  })

  test('a paid reward stays on the list without a name', async ({ client, assert }) => {
    const { owner, referrer, referral } = await createHired(client)
    const url = `/employer/referrals/${referral.id}`
    await post(client, owner, `${url}/answer`, { answer: 'stayed' })
    await post(client, owner, `${url}/paid`)
    await deleteAccount(referrer)
    const rewards = await rewardList(client, owner)
    assert.equal(rewards[0].status, 'paid')
    assert.isNull(rewards[0].referrer)
  })

  test('an applicant who was not hired: only the number stays', async ({ client, assert }) => {
    const { owner, job, referrer, link } = await createReferring()
    const candidate = await createUser()
    const visitor = browser(client, candidate)
    await visitor.open(job, link)
    const application = await visitor.apply(job)
    const before = await props(client, referrer, '/referrals')
    await deleteAccount(candidate)
    // The one who referred cannot tell that the account is gone.
    assert.deepEqual(await props(client, referrer, '/referrals'), before)
    const page = await props(client, owner, `/employer/applications/${application.id}`)
    assert.isNull(page.referral)
  })

  test('an applicant who was hired: the company still owes the reward', async ({
    client,
    assert,
  }) => {
    const { owner, referrer, candidate, referral } = await createHired(client)
    await deleteAccount(candidate)
    const rewards = await rewardList(client, owner)
    assert.equal(rewards[0].applicant, 'Deleted candidate')
    await post(client, owner, `/employer/referrals/${referral.id}/answer`, { answer: 'stayed' })
    assert.deepEqual(await seen(client, referrer), { applied: 1, rewards: ['due'] })
  })

  test('a colleague who confirmed it: the reward stays', async ({ client, assert }) => {
    const { company, owner, referral } = await createHired(client)
    const colleague = await addMember(company)
    await post(client, colleague, `/employer/referrals/${referral.id}/answer`, { answer: 'stayed' })
    await deleteAccount(colleague)
    const rewards = await rewardList(client, owner)
    assert.equal(rewards[0].status, 'due')
    assert.isNull(rewards[0].answeredBy)
  })
})

test.group('Referrals and the match', (group) => {
  setup(group)

  test('a referral changes no score, no order and no file', async ({ client, assert }) => {
    const { owner, job, link } = await createReferring()
    const tags = await Tag.findOrCreateMany(['TypeScript', 'PostgreSQL'])
    await job
      .related('tags')
      .sync(Object.fromEntries(tags.map((tag) => [tag.id, { required: true, min_years: null }])))
    const applications: Application[] = []
    for (const skills of [
      ['TypeScript'],
      ['TypeScript', 'PostgreSQL'],
      ['TypeScript'],
      ['Baking'],
    ]) {
      const candidate = await createUser()
      for (const name of skills) await addSkill(candidate.id, { name })
      const application = await createApplication(job, candidate)
      const profileSnapshot = makeSnapshot(await loadStructuredProfile(candidate.id))
      applications.push(await application.merge({ profileSnapshot }).save())
    }

    const base = `/employer/jobs/${job.id}`
    const everything = async () => {
      const csv = await client.get(`${base}/applicants.csv`).loginAs(owner)
      const scores = []
      for (const { id } of applications) {
        const shown = await prop(client, owner, `/employer/applications/${id}`, 'application')
        scores.push(shown.match)
      }
      return {
        newest: await prop(client, owner, `${base}/applicants`, 'applications'),
        match: await prop(client, owner, `${base}/applicants?sort=match`, 'applications'),
        rating: await prop(client, owner, `${base}/applicants?sort=rating`, 'applications'),
        shortlist: await prop(client, owner, `${base}/shortlist`, 'rows'),
        scores,
        csv: csv.text(),
      }
    }
    const before = await everything()
    assert.isAbove(before.match[0].match.score, before.match[3].match.score)

    // The one with the least to show, and one of the two that are alike.
    for (const application of [applications[3], applications[0]]) {
      await Referral.create({
        linkId: link.id,
        applicationId: application.id,
        amount: 100_000,
        currency: 'EUR',
        stayDays: 1,
        status: 'applied',
      })
    }
    assert.deepEqual(await everything(), before)
    assert.isNotNull(
      await prop(client, owner, `/employer/applications/${applications[3].id}`, 'referral')
    )
  })
})
