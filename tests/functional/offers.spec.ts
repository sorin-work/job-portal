import { createHash } from 'node:crypto'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { ApiClient } from '@japa/api-client'
import Application from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import AuditLog from '#models/audit_log'
import Offer from '#models/offer'
import OfferSigning from '#models/offer_signing'
import OfferTemplate from '#models/offer_template'
import User from '#models/user'
import ApplicationStatusNotification from '#mails/application_status_notification'
import OfferAnswerNotification from '#mails/offer_answer_notification'
import OfferNotification from '#mails/offer_notification'
import { calendarDate } from '#domain/availability'
import { OFFER_LIMITS, addDays, type OfferTerms } from '#domain/offer'
import { deleteAccount } from '#services/account_deletion'
import { backgroundWorkDone } from '#services/identity/background'
import {
  acceptByTyping,
  acceptedOfferOf,
  declineOffer,
  previewOf,
  saveDraft,
  sendOffer,
  withdrawOffer,
  workOnOffers,
} from '#services/offer_service'
import MockSigning from '#services/signing/mock'
import { swapSigningProvider } from '#services/signing/registry'
import { refreshSignings } from '#services/signing/signing_service'
import {
  addMember,
  createApplication,
  createCompany,
  createJob,
  createUser,
  drainJobs,
} from '#tests/helpers'

const day = (days: number) => addDays(calendarDate(), days)

const form = (overrides: Record<string, unknown> = {}) => ({
  role: 'Backend Developer',
  kind: 'employee',
  amount: '60000',
  currency: 'EUR',
  period: 'year',
  hoursPerWeek: '37.5',
  startDate: day(40),
  endDate: '',
  validUntil: day(7),
  body: 'Dear {{candidate}}, we offer you **{{role}}** for {{pay}}.',
  ...overrides,
})

const terms = (overrides: Partial<OfferTerms> = {}): OfferTerms => ({
  role: 'Backend Developer',
  kind: 'employee',
  pay: { cents: 6_000_000, currency: 'EUR', period: 'year' },
  hoursPerWeek: 37.5,
  startDate: day(40),
  endDate: null,
  validUntil: day(7),
  ...overrides,
})

async function applicant(status: Application['status'] = 'interview') {
  const { company, owner } = await createCompany({ name: 'Acme' })
  const job = await createJob(company, { title: 'Backend Developer' })
  const candidate = await createUser({ fullName: 'Kim Candidate' })
  const application = await createApplication(job, candidate, status)
  return { company, owner, job, candidate, application }
}
type Set = Awaited<ReturnType<typeof applicant>>

/** An offer that was sent, without going through the pages. */
async function sent(set: Set, overrides: Partial<OfferTerms> = {}, body = 'Dear {{candidate}}') {
  const draft = await saveDraft(set.application, set.owner, { terms: terms(overrides), body })
  const application = await Application.query()
    .where('id', set.application.id)
    .preload('job', (q) => q.preload('company'))
    .firstOrFail()
  const { hash } = await previewOf(draft, application, set.owner)
  await sendOffer(draft, set.owner, hash)
  return Offer.findOrFail(draft.id)
}

async function accepted(set: Set) {
  const offer = await sent(set)
  await acceptByTyping(offer, set.candidate, 'Kim Candidate', offer.recordHash)
  return offer.refresh()
}

function browser(client: ApiClient, user: User) {
  const send = (method: 'post' | 'put' | 'delete', url: string, body: object = {}) =>
    client[method](url).json(body).withCsrfToken().loginAs(user).redirects(0)
  return {
    post: (url: string, body?: object) => send('post', url, body),
    put: (url: string, body?: object) => send('put', url, body),
    delete: (url: string) => send('delete', url),
    get: (url: string) => client.get(url).loginAs(user).redirects(0),
    page: async (url: string) => {
      const response = await client.get(url).loginAs(user).withInertia()
      response.assertStatus(200)
      return response.inertiaProps as Record<string, any>
    },
    move: (application: Application, status: string) =>
      send('post', `/employer/applications/${application.id}/status`, { status }),
  }
}

const accept = (offer: Offer, overrides: object = {}) => ({
  agree: true,
  name: 'Kim Candidate',
  hash: offer.recordHash,
  ...overrides,
})

/* What a test wants to know of something it has to wait for. */
const fresh = async <Row extends { refresh(): Promise<any> }, Key extends keyof Row>(
  row: Row,
  key: Key
): Promise<Row[Key]> => {
  await row.refresh()
  return row[key]
}
type Answer = Awaited<ReturnType<ReturnType<typeof browser>['post']>>
const answers = async (status: number, request: PromiseLike<Answer>) => {
  const response = await request
  response.assertStatus(status)
}
const errorOf = async (request: PromiseLike<Answer>) => {
  const response = await request
  return response.flashMessage('error')
}
const onPage = async (
  person: ReturnType<typeof browser>,
  url: string,
  prop: string,
  key: string
) => {
  const page = await person.page(url)
  return page[prop][key]
}
const acceptedId = async ({ application }: Set) => {
  const offer = await acceptedOfferOf(application.id)
  return offer?.id
}
const worked = async (what: 'expired' | 'reminded' | 'forgotten', now?: DateTime<true>) => {
  const counts = await workOnOffers(now)
  return counts[what]
}

const isNews = (news: string) => (sentMail: OfferNotification) =>
  (sentMail.toQueue() as { news: string }).news === news

/** As if time had passed: the offer ran out a minute ago. */
const runOut = (offer: Offer) =>
  Offer.query()
    .where('id', offer.id)
    .update({ expires_at: DateTime.now().minus({ minutes: 1 }).toJSDate() })

test.group('Offers', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('from the draft to the yes', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const set = await applicant()
    const { application, owner, candidate } = set
    const team = browser(client, owner)

    const start = await team.page(`/employer/applications/${application.id}/offer`)
    assert.equal(start.values.role, 'Backend Developer')
    assert.equal(start.values.amount, '')
    assert.isNull(start.draftId)

    const saved = await team.put(`/employer/applications/${application.id}/offer`, form())
    const offer = await Offer.findByOrFail('applicationId', application.id)
    saved.assertHeader('location', `/employer/offers/${offer.id}`)
    assert.equal(offer.payCents, 6_000_000)
    assert.equal(offer.hoursPerWeek, 37.5)
    assert.isNull(offer.version)

    // Nobody but the team knows about a draft.
    mails.assertNoneQueued()
    await answers(404, browser(client, candidate).get(`/offers/${offer.id}`))
    const before = await browser(client, candidate).page(`/applications/${application.id}`)
    assert.isNull(before.offer)

    const preview = await team.page(`/employer/offers/${offer.id}`)
    assert.include(preview.document.html, '<strong>Backend Developer</strong> for €60,000 per year')
    assert.isTrue(preview.can.send)

    await team.post(`/employer/offers/${offer.id}/send`, { hash: preview.draft.hash })
    await offer.refresh()
    await application.refresh()
    assert.equal(offer.status, 'sent')
    assert.equal(offer.version, 1)
    assert.equal(offer.recordHash, createHash('sha256').update(offer.record!).digest('hex'))
    assert.equal(application.status, 'offer')
    mails.assertQueued(OfferNotification, isNews('sent'))
    // One email about it, not two.
    mails.assertNotQueued(ApplicationStatusNotification)

    const page = await browser(client, candidate).page(`/offers/${offer.id}`)
    assert.equal(page.offer.state, 'open')
    assert.equal(page.document.html, preview.document.html)
    assert.isNull(page.provider)
    assert.notInclude(JSON.stringify(page), '{{candidate}}')

    await browser(client, candidate).post(
      `/offers/${offer.id}/accept`,
      accept(offer, { name: '  Kim C. Candidate ' })
    )
    await offer.refresh()
    await application.refresh()
    assert.equal(offer.status, 'accepted')
    assert.equal(offer.signedName, 'Kim C. Candidate')
    assert.isNotNull(offer.acceptedAt)
    // The yes allows the move; a person makes it.
    assert.equal(application.status, 'offer')
    mails.assertQueued(OfferAnswerNotification, (m) => m.message.hasTo(owner.email))
    mails.assertQueued(OfferNotification, isNews('accepted'))
    assert.equal(await acceptedId(set), offer.id)

    await team.move(application, 'hired')
    await application.refresh()
    assert.equal(application.status, 'hired')
  })

  test('a draft with mistakes is refused, field by field', async ({ client, assert }) => {
    const { application, owner } = await applicant()
    const wrong: Array<[string, Record<string, unknown>]> = [
      ['amount', { amount: '60,000' }],
      ['amount', { amount: '0' }],
      ['kind', { kind: 'intern' }],
      ['currency', { currency: 'XXX' }],
      ['hoursPerWeek', { hoursPerWeek: '37.3' }],
      ['hoursPerWeek', { hoursPerWeek: '100' }],
      ['startDate', { startDate: '2027-02-30' }],
      ['startDate', { startDate: day(-1) }],
      ['endDate', { endDate: day(1) }],
      ['validUntil', { validUntil: day(41) }],
      ['body', { body: 'Hello {{candidate.email}}' }],
      ['body', { body: '' }],
    ]
    for (const [field, values] of wrong) {
      const response = await browser(client, owner).put(
        `/employer/applications/${application.id}/offer`,
        form(values)
      )
      const errors = response.flashMessage('errorsBag') ?? {}
      assert.property(errors, field, JSON.stringify(values))
    }
    assert.isNull(await Offer.findBy('applicationId', application.id))
  })

  test('there is one draft, and only an unchanged one can be sent', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const url = `/employer/applications/${set.application.id}/offer`
    const member = await addMember(set.company)
    await browser(client, member).put(url, form())
    const [offer] = await Offer.query().where('application_id', set.application.id)
    const seen = await browser(client, set.owner).page(`/employer/offers/${offer.id}`)

    // A colleague changes the pay while the owner reads.
    await browser(client, member).put(url, form({ amount: '90000' }))
    assert.lengthOf(await Offer.query().where('application_id', set.application.id), 1)
    const send = () =>
      browser(client, set.owner).post(`/employer/offers/${offer.id}/send`, {
        hash: seen.draft.hash,
      })
    assert.include(await errorOf(send()), 'has changed')
    assert.equal(await fresh(offer, 'status'), 'draft')
    // Nor without a hash at all.
    await browser(client, set.owner).post(`/employer/offers/${offer.id}/send`)
    assert.equal(await fresh(offer, 'status'), 'draft')
  })

  test('a text with gaps can be saved but not sent', async ({ client, assert }) => {
    mail.fake()
    const { application, owner } = await applicant()
    const team = browser(client, owner)
    const body = 'You work in [fill in: place of work].'
    await team.put(`/employer/applications/${application.id}/offer`, form({ body }))
    const offer = await Offer.findByOrFail('applicationId', application.id)
    const page = await team.page(`/employer/offers/${offer.id}`)
    assert.include(page.draft.problem, '[fill in: place of work]')
    await team.post(`/employer/offers/${offer.id}/send`, { hash: page.draft.hash })
    assert.equal(await fresh(offer, 'status'), 'draft')
  })

  test('members write, owners send, withdraw and call off', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const member = browser(client, await addMember(set.company))
    const offer = await sent(set)
    const page = await member.page(`/employer/offers/${offer.id}`)
    assert.deepEqual(page.can, { send: false, withdraw: false, callOff: false, change: true })
    await answers(403, member.post(`/employer/offers/${offer.id}/withdraw`))
    await member.put(`/employer/applications/${set.application.id}/offer`, form())
    const draft = await Offer.query().where('status', 'draft').firstOrFail()
    const hash = await onPage(member, `/employer/offers/${draft.id}`, 'draft', 'hash')
    await answers(403, member.post(`/employer/offers/${draft.id}/send`, { hash }))
    await acceptByTyping(offer, set.candidate, 'Kim', offer.recordHash)
    await answers(403, member.post(`/employer/offers/${offer.id}/call-off`))
    assert.equal(await fresh(offer, 'status'), 'accepted')
  })

  test('nobody else finds an offer', async ({ client }) => {
    mail.fake()
    const set = await applicant()
    const offer = await accepted(set)
    const { owner: stranger } = await createCompany()
    for (const path of ['', '/print', '/record']) {
      await answers(404, browser(client, stranger).get(`/employer/offers/${offer.id}${path}`))
      await answers(404, browser(client, await createUser()).get(`/offers/${offer.id}${path}`))
    }
    await answers(404, browser(client, stranger).post(`/employer/offers/${offer.id}/call-off`))
    await answers(
      404,
      browser(client, stranger).get(`/employer/applications/${set.application.id}/offer`)
    )
    await answers(
      404,
      browser(client, stranger).put(`/employer/applications/${set.application.id}/offer`, form())
    )
  })

  test('only the candidate can answer, and to accept only with a confirmed address', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const set = await applicant()
    const offer = await sent(set)
    const other = browser(client, await createUser())
    await answers(404, other.post(`/offers/${offer.id}/accept`, accept(offer)))
    await answers(404, other.post(`/offers/${offer.id}/decline`))
    await answers(403, browser(client, set.owner).post(`/offers/${offer.id}/accept`, accept(offer)))

    set.candidate.emailVerifiedAt = null
    await set.candidate.save()
    const me = browser(client, set.candidate)
    const page = await me.page(`/offers/${offer.id}`)
    assert.isFalse(page.emailConfirmed)
    const response = await me.post(`/offers/${offer.id}/accept`, accept(offer))
    response.assertHeader('location', '/verify-email')
    assert.equal(await fresh(offer, 'status'), 'sent')
  })

  test('a yes needs the tick, a name and the offer that was read', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const offer = await sent(set)
    const me = browser(client, set.candidate)
    for (const wrong of [
      { agree: false },
      { name: ' ' },
      { hash: undefined },
      { hash: 'a'.repeat(64) },
    ]) {
      await me.post(`/offers/${offer.id}/accept`, accept(offer, wrong))
      assert.equal(await fresh(offer, 'status'), 'sent', JSON.stringify(wrong))
    }
  })

  test('a second click changes nothing and sends nothing', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const set = await applicant()
    const draft = await saveDraft(set.application, set.owner, { terms: terms(), body: 'Hello' })
    const team = browser(client, set.owner)
    const hash = await onPage(team, `/employer/offers/${draft.id}`, 'draft', 'hash')
    await team.post(`/employer/offers/${draft.id}/send`, { hash })
    const again = await team.post(`/employer/offers/${draft.id}/send`, { hash })
    assert.isUndefined(again.flashMessage('error'))
    const offer = await Offer.findOrFail(draft.id)

    const me = browser(client, set.candidate)
    await me.post(`/offers/${offer.id}/accept`, accept(offer))
    const { acceptedAt } = await offer.refresh()
    await me.post(`/offers/${offer.id}/accept`, accept(offer, { name: 'Somebody Else' }))
    await offer.refresh()
    assert.equal(offer.signedName, 'Kim Candidate')
    assert.equal(offer.acceptedAt!.toMillis(), acceptedAt!.toMillis())
    // Sent and accepted, one each; and one for the team.
    mails.assertQueuedCount(OfferNotification, 2)
    mails.assertQueuedCount(OfferAnswerNotification, 1)
    assert.lengthOf(await AuditLog.query().where('action', 'offer.send'), 1)
    const steps = await ApplicationStatusChange.query()
      .where('application_id', set.application.id)
      .where('to_status', 'offer')
    assert.lengthOf(steps, 1)
    // A no after the yes comes too late.
    await me.post(`/offers/${offer.id}/decline`)
    assert.equal(await fresh(offer, 'status'), 'accepted')
  })

  test('a changed offer takes the place of the one before', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const set = await applicant()
    const first = await sent(set)
    const before = first.record
    const me = browser(client, set.candidate)

    // While the new one is only a draft the first can still be accepted.
    await saveDraft(set.application, set.owner, { terms: terms(), body: 'New' })
    assert.equal(await onPage(me, `/offers/${first.id}`, 'offer', 'state'), 'open')

    const second = await sent(set, { pay: { cents: 6_500_000, currency: 'EUR', period: 'year' } })
    assert.equal(second.version, 2)
    await first.refresh()
    assert.equal(first.status, 'withdrawn')
    assert.equal(first.withdrawnBecause, 'replaced')
    assert.equal(first.record, before)
    mails.assertNotQueued(OfferNotification, isNews('withdrawn'))

    // The tab with the first version is still open, with its hash or the new one.
    const stale = await me.post(`/offers/${first.id}/accept`, accept(first))
    assert.include(stale.flashMessage('error'), 'withdrawn')
    await me.post(`/offers/${first.id}/accept`, accept(second))
    await me.post(`/offers/${second.id}/accept`, accept(first))
    assert.isNull(await acceptedOfferOf(set.application.id))
    const page = await me.page(`/offers/${first.id}`)
    assert.isTrue(page.offer.replaced)
    assert.deepInclude(page.others[0], { id: second.id, state: 'open' })

    await me.post(`/offers/${second.id}/accept`, accept(second))
    assert.equal(await acceptedId(set), second.id)
  })

  test('what was sent does not change with names, templates or drafts', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const set = await applicant()
    const offer = await sent(set, {}, '{{company}} and {{candidate}}')
    set.company.name = 'Acme Holding'
    await set.company.save()
    await saveDraft(set.application, set.owner, { terms: terms({ role: 'Cook' }), body: 'x' })
    const page = await browser(client, set.candidate).page(`/offers/${offer.id}`)
    assert.include(page.document.html, 'Acme and Kim Candidate')
    assert.equal(page.document.company, 'Acme')
    assert.equal(page.document.role, 'Backend Developer')

    const file = await browser(client, set.candidate).get(`/offers/${offer.id}/record`)
    file.assertStatus(200)
    const text = file.response.text || file.response.body.toString()
    assert.equal(createHash('sha256').update(text).digest('hex'), offer.recordHash)
    // Whom it went to by email is not part of it.
    assert.notInclude(offer.record!, set.candidate.email)
  })

  test('accepting in the last moment works, and after it does not', async ({ assert }) => {
    const { mails } = mail.fake()
    const set = await applicant()
    const offer = await sent(set)
    await runOut(offer)
    await assert.rejects(
      () => acceptByTyping(offer, set.candidate, 'Kim', offer.recordHash),
      /time to answer/
    )
    await assert.rejects(() => withdrawOffer(offer), /not open any more/)

    assert.equal(await worked('expired'), 1)
    assert.equal(await worked('expired'), 0)
    assert.equal(await fresh(offer, 'status'), 'expired')
    mails.assertQueuedCount(OfferAnswerNotification, 1)

    // The next one can go out, and counts on.
    const next = await sent(set)
    assert.equal(next.version, 2)
  })

  test('a new offer can follow one that ran out a moment ago', async ({ assert }) => {
    mail.fake()
    const set = await applicant()
    const first = await sent(set)
    await runOut(first)
    await sent(set)
    assert.equal(await fresh(first, 'status'), 'expired')
  })

  test('one reminder before the end', async ({ assert }) => {
    const { mails } = mail.fake()
    const set = await applicant()
    const offer = await sent(set)
    assert.equal(await worked('reminded'), 0)
    const soon = offer.expiresAt!.minus({ hours: 47 }) as DateTime<true>
    assert.equal(await worked('reminded', soon), 1)
    assert.equal(await worked('reminded', soon.plus({ hours: 5 })), 0)
    mails.assertQueued(OfferNotification, isNews('reminder'))
    mails.assertQueuedCount(OfferNotification, 2)
  })

  test('withdrawing and declining', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const set = await applicant()
    const offer = await sent(set)
    await browser(client, set.owner).post(`/employer/offers/${offer.id}/withdraw`)
    assert.equal(await fresh(offer, 'status'), 'withdrawn')
    mails.assertQueued(OfferNotification, isNews('withdrawn'))
    await assert.rejects(
      () => acceptByTyping(offer, set.candidate, 'Kim', offer.recordHash),
      /withdrawn/
    )

    const second = await sent(set)
    const me = browser(client, set.candidate)
    await me.post(`/offers/${second.id}/decline`, { reason: 'Too far away.' })
    assert.equal(await fresh(second, 'status'), 'declined')
    mails.assertQueued(OfferAnswerNotification, (m) => m.subject.includes('declined'))
    const page = await browser(client, set.owner).page(`/employer/offers/${second.id}`)
    assert.equal(page.offer.declineReason, 'Too far away.')
    await assert.rejects(
      () => acceptByTyping(second, set.candidate, 'Kim', second.recordHash),
      /declined/
    )
  })

  test('the stages: hired without any offer, but not past an open one', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const without = await applicant('offer')
    await browser(client, without.owner).move(without.application, 'hired')
    assert.equal(await fresh(without.application, 'status'), 'hired')

    const set = await applicant()
    const team = browser(client, set.owner)
    const offer = await sent(set)
    for (const to of ['hired', 'interview', 'reviewing']) {
      assert.isString(await errorOf(team.move(set.application, to)))
      assert.equal(await fresh(set.application, 'status'), 'offer')
    }
    // Agreed by telephone after a no: possible as before.
    await declineOffer(offer, set.candidate, null)
    await team.move(set.application, 'hired')
    assert.equal(await fresh(set.application, 'status'), 'hired')
  })

  test('rejecting takes an open offer along and stops at an accepted one', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const set = await applicant()
    const offer = await sent(set)
    await browser(client, set.owner).move(set.application, 'rejected')
    assert.equal(await fresh(offer, 'withdrawnBecause'), 'rejected')
    mails.assertNotQueued(OfferNotification, isNews('withdrawn'))
    await assert.rejects(() => acceptByTyping(offer, set.candidate, 'Kim', offer.recordHash))

    const other = await applicant()
    const yes = await accepted(other)
    const team = browser(client, other.owner)
    const refused = await team.move(other.application, 'rejected')
    assert.include(refused.flashMessage('error'), 'accepted')
    assert.equal(await fresh(other.application, 'status'), 'offer')

    await team.post(`/employer/offers/${yes.id}/call-off`)
    assert.equal(await fresh(yes, 'status'), 'called_off')
    assert.isNull(await acceptedOfferOf(other.application.id))
    mails.assertQueued(OfferNotification, isNews('called_off'))
    await team.move(other.application, 'rejected')
    assert.equal(await fresh(other.application, 'status'), 'rejected')
  })

  test('nothing is called off after the hire', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const offer = await accepted(set)
    const team = browser(client, set.owner)
    await team.move(set.application, 'hired')
    await team.post(`/employer/offers/${offer.id}/call-off`)
    assert.equal(await fresh(offer, 'status'), 'accepted')
  })

  test('withdrawing the application ends an open offer and leaves an accepted one', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const open = await applicant()
    const offer = await sent(open)
    await browser(client, open.candidate).post(`/applications/${open.application.id}/withdraw`)
    assert.equal(await fresh(offer, 'withdrawnBecause'), 'application')

    const set = await applicant()
    const yes = await accepted(set)
    await browser(client, set.candidate).post(`/applications/${set.application.id}/withdraw`)
    assert.equal(await fresh(set.application, 'status'), 'withdrawn')
    assert.equal(await fresh(yes, 'status'), 'accepted')
    const closed = await browser(client, set.owner).put(
      `/employer/applications/${set.application.id}/offer`,
      form()
    )
    assert.include(closed.flashMessage('error'), 'closed')
  })

  test('a closed advert does not matter, a hidden one stops sending and accepting', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const set = await applicant()
    set.job.status = 'closed'
    await set.job.save()
    const offer = await sent(set)
    assert.equal(offer.status, 'sent')

    set.job.hiddenAt = DateTime.now()
    await set.job.save()
    const me = browser(client, set.candidate)
    assert.equal(await onPage(me, `/offers/${offer.id}`, 'offer', 'state'), 'hold')
    await me.post(`/offers/${offer.id}/accept`, accept(offer))
    assert.equal(await fresh(offer, 'status'), 'sent')
    await assert.rejects(() => sent(set), /hidden/)

    set.job.hiddenAt = null
    await set.job.save()
    await me.post(`/offers/${offer.id}/accept`, accept(offer))
    assert.equal(await fresh(offer, 'status'), 'accepted')
  })

  test('deleting the account keeps what was agreed and nothing else', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const set = await applicant()
    const old = await sent(set)
    await declineOffer(old, set.candidate, 'A private reason')
    const yes = await accepted(set)
    const open = await applicant()
    await Application.query()
      .where('id', open.application.id)
      .update({ candidate_id: set.candidate.id })
    await sent({ ...open, application: await open.application.refresh() })

    await deleteAccount(set.candidate)
    const left = await Offer.query().whereIn('application_id', [
      set.application.id,
      open.application.id,
    ])
    assert.deepEqual(
      left.map((offer) => offer.id),
      [yes.id]
    )
    const page = await browser(client, set.owner).page(`/employer/offers/${yes.id}`)
    assert.equal(page.document.candidate, 'Kim Candidate')
    assert.isTrue(page.application.deleted)
    await answers(200, browser(client, set.owner).get(`/employer/offers/${yes.id}/print`))
    // The company can still say that it is off; there is nobody to write to.
    await browser(client, set.owner).post(`/employer/offers/${yes.id}/call-off`)
    assert.equal(await fresh(yes, 'status'), 'called_off')

    const years = (count: number) => DateTime.now().plus({ years: count }) as DateTime<true>
    assert.equal(await worked('forgotten', years(9)), 0)
    assert.equal(await worked('forgotten', years(11)), 1)
  })

  test('an account cannot be brought back by a yes that is on its way', async ({ assert }) => {
    mail.fake()
    const set = await applicant()
    const offer = await sent(set)
    await deleteAccount(set.candidate)
    await assert.rejects(
      () => acceptByTyping(offer, set.candidate, 'Kim', offer.recordHash),
      /not here any more/
    )
  })

  test('the activity log says who did what, without pay or the name', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const set = await applicant()
    const team = browser(client, set.owner)
    await team.put(`/employer/applications/${set.application.id}/offer`, form())
    const draft = await Offer.findByOrFail('applicationId', set.application.id)
    const hash = await onPage(team, `/employer/offers/${draft.id}`, 'draft', 'hash')
    await team.post(`/employer/offers/${draft.id}/send`, { hash })
    await team.post(`/employer/offers/${draft.id}/withdraw`)
    const entries = await AuditLog.query().where('company_id', set.company.id).orderBy('id')
    assert.deepEqual(
      entries.map((entry) => entry.action),
      ['offer.draft', 'offer.send', 'offer.withdraw']
    )
    for (const { meta } of entries) assert.deepEqual(meta, { application: set.application.id })
  })

  test('only drafts can be deleted', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const team = browser(client, set.owner)
    const offer = await sent(set)
    await team.delete(`/employer/offers/${offer.id}`)
    assert.isNotNull(await Offer.find(offer.id))
    const draft = await saveDraft(set.application, set.owner, { terms: terms(), body: 'x' })
    await team.delete(`/employer/offers/${draft.id}`)
    assert.isNull(await Offer.find(draft.id))
  })

  test('only an accepted offer is printed', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const offer = await sent(set)
    const me = browser(client, set.candidate)
    await answers(404, me.get(`/offers/${offer.id}/print`))
    await me.post(`/offers/${offer.id}/accept`, accept(offer))
    for (const page of [
      await me.page(`/offers/${offer.id}/print`),
      await browser(client, set.owner).page(`/employer/offers/${offer.id}/print`),
    ]) {
      assert.equal(page.offer.signedName, 'Kim Candidate')
      assert.equal(page.offer.hash, offer.recordHash)
    }
  })

  test('templates belong to a company, and its owners change them', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const team = browser(client, owner)
    const list = '/employer/offer-templates'
    await team.post(list, { name: 'Permanent', body: 'Dear {{candidate}}' })
    const template = await OfferTemplate.findByOrFail('companyId', company.id)
    const wrong = await team.put(`${list}/${template.id}`, { name: 'X Y', body: '{{nope}}' })
    assert.property(wrong.flashMessage('errorsBag'), 'body')
    await team.put(`${list}/${template.id}`, { name: 'Permanent job', body: 'Hello {{role}}' })
    assert.equal(await fresh(template, 'name'), 'Permanent job')

    const member = browser(client, await addMember(company))
    const seen = await member.page(list)
    assert.lengthOf(seen.templates, 1)
    await answers(403, member.post(list, { name: 'Mine', body: 'x' }))
    await answers(403, member.delete(`${list}/${template.id}`))
    const other = await createCompany()
    const stranger = browser(client, other.owner)
    await answers(404, stranger.put(`${list}/${template.id}`, { name: 'Mine', body: 'x' }))
    await answers(404, stranger.delete(`${list}/${template.id}`))

    for (let i = 1; i < OFFER_LIMITS.templates + 2; i++) {
      await team.post(list, { name: `Text ${i}`, body: 'x' })
    }
    assert.lengthOf(
      await OfferTemplate.query().where('company_id', company.id),
      OFFER_LIMITS.templates
    )
    await team.delete(`${list}/${template.id}`)
    assert.isNull(await OfferTemplate.find(template.id))
  })
})

test.group('Offers by email', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('an email that has become pointless is left out', async ({ assert }) => {
    const set = await applicant()
    const offer = await sent(set)
    await withdrawOffer(offer)
    await sent(set)
    const waiting = await db.from('background_jobs').where('kind', 'mail').orderBy('id')
    assert.lengthOf(waiting, 3)
    mail.fake()
    const results = await drainJobs()
    // The first offer is gone by now. That it was withdrawn is still said.
    assert.deepEqual(
      results.map(({ result }) => result),
      ['dropped', 'sent', 'sent']
    )
  })
})

test.group('Offers signed at a provider', (group) => {
  let mock: MockSigning
  group.each.setup(() => {
    mock = new MockSigning({ secret: 'test' })
    return swapSigningProvider(mock)
  })
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  const webhook = (client: ApiClient, event: { body: string; headers: Record<string, string> }) =>
    client
      .post('/webhooks/signing/mock')
      .header('content-type', 'application/json')
      .header('mock-signature', event.headers['mock-signature'])
      .json(JSON.parse(event.body))

  async function started(client: ApiClient, set: Set) {
    const offer = await sent(set)
    const me = browser(client, set.candidate)
    const response = await me.post(`/offers/${offer.id}/sign`)
    const signing = await OfferSigning.findByOrFail('offerId', offer.id)
    response.assertHeader('location', `/signing/mock/${signing.sessionId}`)
    return { offer, me, signing }
  }

  test('the test provider signs through its webhook', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const { offer, me, signing } = await started(client, set)
    const page = await me.page(`/offers/${offer.id}`)
    assert.equal(page.provider, 'the test provider')
    // A name typed here is not what this offer asks for.
    await me.post(`/offers/${offer.id}/accept`, accept(offer))
    assert.equal(await fresh(offer, 'status'), 'sent')
    // The same session for a second click.
    await me.post(`/offers/${offer.id}/sign`)
    assert.equal(await fresh(signing, 'sessionId'), signing.sessionId)

    await answers(
      404,
      browser(client, await createUser()).get(`/signing/mock/${signing.sessionId}`)
    )
    await me.post(`/signing/mock/${signing.sessionId}`, { outcome: 'sign' })
    await backgroundWorkDone()
    await offer.refresh()
    assert.equal(offer.status, 'accepted')
    assert.equal(offer.signing, 'mock')
    assert.equal(offer.signedName, 'Kim Candidate')
    assert.equal(await fresh(signing, 'status'), 'signed')
  })

  test('an event without a valid signature is refused', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const { offer, signing } = await started(client, set)
    const forged = new MockSigning({ secret: 'other' }).finish(signing.sessionId!, {
      status: 'signed',
      signedName: 'Kim',
      recordHash: offer.recordHash,
    })
    await answers(400, webhook(client, forged))
    await answers(404, client.post('/webhooks/signing/other').json({}))
    await backgroundWorkDone()
    assert.equal(await fresh(offer, 'status'), 'sent')
  })

  test('a signature after the end counts for nothing', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const { offer, signing } = await started(client, set)
    await withdrawOffer(offer)
    const event = mock.finish(signing.sessionId!, {
      status: 'signed',
      signedName: 'Kim',
      recordHash: offer.recordHash,
    })
    await answers(200, webhook(client, event))
    await backgroundWorkDone()
    assert.equal(await fresh(offer, 'status'), 'withdrawn')
    assert.equal(await fresh(signing, 'status'), 'late')
  })

  test('another document is no yes to this one', async ({ client, assert }) => {
    mail.fake()
    const set = await applicant()
    const { offer, me, signing } = await started(client, set)
    mock.finish(signing.sessionId!, {
      status: 'signed',
      signedName: 'Kim',
      recordHash: 'b'.repeat(64),
    })
    await me.get(`/offers/${offer.id}/signed`)
    assert.equal(await fresh(offer, 'status'), 'sent')
  })

  test('the scheduler makes up for lost events and ends what nobody signs', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const set = await applicant()
    const { offer, signing } = await started(client, set)
    const other = await started(client, await applicant())
    await withdrawOffer(other.offer)
    mock.finish(signing.sessionId!, {
      status: 'signed',
      signedName: 'Kim',
      recordHash: offer.recordHash,
    })
    await refreshSignings()
    assert.equal(await fresh(offer, 'status'), 'accepted')
    assert.equal(await fresh(other.signing, 'status'), 'refused')
  })
})

/**
 * Requests at once need connections of their own, so these tests commit and
 * clean up after themselves. Which of them wins is up to the database; that
 * only one does, and that everybody is told the same, is what counts.
 */
test.group('Offers: at the same time', (group) => {
  const sets: Set[] = []
  group.each.setup(() => {
    mail.fake()
    return async () => {
      mail.restore()
      for (const { company, owner, candidate } of sets.splice(0)) {
        await AuditLog.query().where('company_id', company.id).delete()
        await company.delete()
        await owner.delete()
        await User.query().where('id', candidate.id).delete()
      }
    }
  })

  async function committed() {
    const set = await applicant()
    sets.push(set)
    return set
  }

  test('a yes and a withdrawal: one of them wins', async ({ client, assert }) => {
    for (let round = 0; round < 4; round++) {
      const set = await committed()
      const offer = await sent(set)
      const yes = browser(client, set.candidate)
      const no = browser(client, set.owner)
      const work = [
        () => yes.post(`/offers/${offer.id}/accept`, accept(offer)),
        () => no.post(`/employer/offers/${offer.id}/withdraw`),
      ]
      const [first, second] = round % 2 ? work : work.reverse()
      const responses = await Promise.all([first(), second()])
      const told = responses.filter((response) => response.flashMessage('success'))
      assert.lengthOf(told, 1)
      await offer.refresh()
      assert.include(['accepted', 'withdrawn'], offer.status)
      assert.equal(offer.acceptedAt !== null, offer.status === 'accepted')
    }
  })

  test('a yes, a rejection and a new version never contradict each other', async ({
    client,
    assert,
  }) => {
    const set = await committed()
    const offer = await sent(set)
    await saveDraft(set.application, set.owner, { terms: terms(), body: 'New' })
    const draft = await Offer.query()
      .where('application_id', set.application.id)
      .where('status', 'draft')
      .firstOrFail()
    const team = browser(client, set.owner)
    const hash = await onPage(team, `/employer/offers/${draft.id}`, 'draft', 'hash')
    await Promise.all([
      browser(client, set.candidate).post(`/offers/${offer.id}/accept`, accept(offer)),
      team.move(set.application, 'rejected'),
      team.post(`/employer/offers/${draft.id}/send`, { hash }),
    ])
    await set.application.refresh()
    const live = await Offer.query()
      .where('application_id', set.application.id)
      .whereIn('status', ['sent', 'accepted'])
    assert.isAtMost(live.length, 1)
    if (set.application.status === 'rejected') assert.lengthOf(live, 0)
    else assert.lengthOf(live, 1)
  })

  test('two clicks on accept, and two on send, count once', async ({ client, assert }) => {
    const set = await committed()
    const draft = await saveDraft(set.application, set.owner, { terms: terms(), body: 'Hello' })
    const team = browser(client, set.owner)
    const hash = await onPage(team, `/employer/offers/${draft.id}`, 'draft', 'hash')
    const send = () => team.post(`/employer/offers/${draft.id}/send`, { hash })
    for (const response of await Promise.all([send(), send(), send()])) {
      assert.isUndefined(response.flashMessage('error'))
    }
    const offer = await Offer.findOrFail(draft.id)
    assert.equal(offer.version, 1)
    const me = browser(client, set.candidate)
    const yes = () => me.post(`/offers/${offer.id}/accept`, accept(offer))
    for (const response of await Promise.all([yes(), yes(), yes()])) {
      assert.isUndefined(response.flashMessage('error'))
    }
    const log = await AuditLog.query()
      .where('subject_type', 'offer')
      .where('subject_id', offer.id)
      .where('action', 'offer.send')
    assert.lengthOf(log, 1)
  })

  test('deleting the account while accepting ends without an error', async ({ assert }) => {
    for (let round = 0; round < 3; round++) {
      const set = await committed()
      const offer = await sent(set)
      const [deleted, yes] = await Promise.allSettled([
        deleteAccount(set.candidate),
        acceptByTyping(offer, set.candidate, 'Kim', offer.recordHash),
      ])
      assert.equal(deleted.status, 'fulfilled')
      const left = await Offer.find(offer.id)
      // Accepted first and kept, or deleted first and refused.
      assert.equal(left !== null, yes.status === 'fulfilled')
      if (yes.status === 'rejected') assert.match(yes.reason.message, /not here any more/)
    }
  })
})
