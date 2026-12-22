import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import type { ApiClient } from '@japa/api-client'
import IdentityVerification from '#models/identity_verification'
import User from '#models/user'
import MockIdentity from '#services/identity/mock'
import { IdentityProviderError } from '#services/identity/provider'
import { providerFromConfig, swapIdentityProvider } from '#services/identity/registry'
import { backgroundWorkDone } from '#services/identity/background'
import { sendRedactions } from '#services/identity/redaction_service'
import { identityBadgeFor, refreshUnsettled } from '#services/identity/verification_service'
import {
  createApplication,
  createCompany,
  createJob,
  createUser as createAnyUser,
} from '#tests/helpers'

const createUser = (fullName = 'Ana Pop') => createAnyUser({ fullName, password: 'my-password' })

type Outcome = Parameters<MockIdentity['finish']>[1]
const VERIFIED: Outcome = {
  status: 'verified',
  reason: null,
  name: { first: 'Ana', last: 'Pop' },
}

/** Presses the button on the profile and returns the check. */
async function start(client: ApiClient, user: User) {
  const response = await client
    .post('/profile/identity')
    .header('x-inertia', 'true')
    .withCsrfToken()
    .loginAs(user)
    .redirects(0)
  const check = await IdentityVerification.query()
    .where('user_id', user.id)
    .orderBy('id', 'desc')
    .firstOrFail()
  return { response, check }
}

/** Sends an event like the provider would: no session, no CSRF token. */
async function send(
  client: ApiClient,
  { body, headers }: ReturnType<MockIdentity['finish']>,
  provider = 'mock'
) {
  const response = await client
    .post(`/webhooks/identity/${provider}`)
    .headers({ ...headers, 'content-type': 'application/json' })
    .json(JSON.parse(body))
  await backgroundWorkDone()
  return response
}

test.group('Identity checks', (group) => {
  let mock: MockIdentity

  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    mock = new MockIdentity({ secret: 'test' })
    return swapIdentityProvider(mock)
  })
  group.each.teardown(() => backgroundWorkDone())

  test('sends the browser to the provider, and to the same session again', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const first = await start(client, user)
    first.response.assertStatus(409)
    first.response.assertHeader(
      'x-inertia-location',
      `/identity/mock/${first.check.providerSessionId}`
    )
    assert.equal(first.check.status, 'pending')

    // After a failure as well: a second session would cost money.
    await send(client, mock.finish(first.check.providerSessionId!, FAILED))
    await first.check.refresh()
    assert.equal(first.check.status, 'failed')
    assert.equal(first.check.reason, 'document_expired')

    const second = await start(client, user)
    second.response.assertStatus(409)
    assert.equal(second.check.id, first.check.id)
    assert.equal(second.check.status, 'pending')
    assert.isNull(second.check.reason)
  })

  test('a session cancelled at the provider makes room for a new one', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const first = await start(client, user)
    mock.finish(first.check.providerSessionId!, { status: 'cancelled', reason: null })
    const second = await start(client, user)
    second.response.assertStatus(409)
    assert.notEqual(second.check.id, first.check.id)
    await first.check.refresh()
    assert.equal(first.check.status, 'cancelled')
  })

  test('a plain form post gets a redirect', async ({ client }) => {
    const user = await createUser()
    const response = await client
      .post('/profile/identity')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    response.assertStatus(302)
  })

  test('a webhook verifies, the name is compared and not stored', async ({ client, assert }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    const response = await send(client, mock.finish(check.providerSessionId!, VERIFIED))
    response.assertStatus(200)

    await check.refresh()
    assert.equal(check.status, 'verified')
    assert.equal(check.nameMatch, 'matches')
    assert.isNotNull(check.verifiedAt)
    const row = await db.from('identity_verifications').where('id', check.id).first()
    assert.sameMembers(Object.keys(row), [
      'id',
      'user_id',
      'provider',
      'reference',
      'provider_session_id',
      'status',
      'reason',
      'name_match',
      'verified_at',
      'created_at',
      'updated_at',
    ])
    assert.deepInclude(await identityBadgeFor(user.id), { name: 'matches' })
  })

  test('repeated and late events change nothing', async ({ client, assert }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    const id = check.providerSessionId!
    const late = mock.finish(id, { status: 'processing', reason: null })
    const lateFailure = mock.finish(id, FAILED)
    const verified = mock.finish(id, VERIFIED)

    await send(client, verified)
    await check.refresh()
    const verifiedAt = check.verifiedAt!.toMillis()
    for (const event of [verified, late, lateFailure, verified]) {
      const response = await send(client, event)
      response.assertStatus(200)
    }
    await check.refresh()
    assert.equal(check.status, 'verified')
    assert.equal(check.nameMatch, 'matches')
    assert.isNull(check.reason)
    assert.equal(check.verifiedAt!.toMillis(), verifiedAt)
  })

  test('"processing" after a failure is settled by asking the provider', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    const id = check.providerSessionId!
    const late = mock.finish(id, { status: 'processing', reason: null })

    // The first attempt's event arrives after its result.
    await send(client, mock.finish(id, FAILED))
    await send(client, late)
    await check.refresh()
    assert.equal(check.status, 'failed')

    // A real second attempt.
    await send(client, mock.finish(id, { status: 'processing', reason: null }))
    await check.refresh()
    assert.equal(check.status, 'processing')
  })

  test('forged, unknown and misaddressed webhooks do nothing', async ({ client, assert }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    const event = mock.finish(check.providerSessionId!, VERIFIED)

    const unsigned = await send(client, { ...event, headers: { 'mock-signature': '' } })
    unsigned.assertStatus(400)
    const forged = await send(
      client,
      new MockIdentity({ secret: 'guess' }).finish(check.providerSessionId!, VERIFIED)
    )
    forged.assertStatus(400)
    const elsewhere = await send(client, event, 'stripe')
    elsewhere.assertStatus(404)
    const unknown = await send(client, mock.finish('mock_nobody', VERIFIED))
    unknown.assertStatus(200)

    await check.refresh()
    assert.equal(check.status, 'pending')
  })

  test('only the webhook route goes without a CSRF token', async ({ client, assert }) => {
    const user = await createUser()
    await client.post('/profile/identity').loginAs(user).redirects(0)
    assert.lengthOf(await IdentityVerification.query().where('user_id', user.id), 0)
  })

  test('coming back proves nothing by itself, but asks the provider', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    await client.get('/profile/identity/return').loginAs(user).redirects(0)
    await check.refresh()
    assert.equal(check.status, 'pending')

    // Done, and the webhook has not arrived.
    mock.finish(check.providerSessionId!, VERIFIED)
    await client.get('/profile/identity/return').loginAs(user).redirects(0)
    await check.refresh()
    assert.equal(check.status, 'verified')
    assert.equal(check.nameMatch, 'matches')
  })

  test('another name on the document is a neutral fact', async ({ client, assert }) => {
    const user = await createUser('Ana Ionescu')
    const { check } = await start(client, user)
    await send(client, mock.finish(check.providerSessionId!, VERIFIED))
    assert.deepInclude(await identityBadgeFor(user.id), { name: 'differs' })

    const profile = await client.get('/profile').withInertia().loginAs(user)
    profile.assertInertiaPropsContains({
      identity: { check: { status: 'verified', nameMatch: 'differs' } },
    })

    // Correcting the profile and comparing again needs no new session.
    await client
      .put('/profile')
      .form({ fullName: 'Ana Pop' })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    assert.isNull(await identityBadgeFor(user.id))
    await client.post('/profile/identity/refresh').withCsrfToken().loginAs(user).redirects(0)
    assert.deepInclude(await identityBadgeFor(user.id), { name: 'matches' })
    assert.lengthOf(await IdentityVerification.query().where('user_id', user.id), 1)
  })

  test('a new name removes the badge, another spelling does not', async ({ client, assert }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    const event = mock.finish(check.providerSessionId!, VERIFIED)
    await send(client, event)
    const rename = (fullName: string) =>
      client.put('/profile').form({ fullName }).withCsrfToken().loginAs(user).redirects(0)

    await rename('ana POP')
    assert.isNotNull(await identityBadgeFor(user.id))
    await rename('Bogdan Marin')
    assert.isNull(await identityBadgeFor(user.id))
    await check.refresh()
    assert.equal(check.nameMatch, 'outdated')

    // The same event again does not bring it back.
    await send(client, event)
    assert.isNull(await identityBadgeFor(user.id))
  })

  test('the badge is for the companies the candidate applied to', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const { owner: stranger } = await createCompany()
    const job = await createJob(company)
    const user = await createUser()
    const application = await createApplication(job, user)
    const page = () =>
      client.get(`/employer/applications/${application.id}`).withInertia().loginAs(owner)

    const { check } = await start(client, user)
    await send(client, mock.finish(check.providerSessionId!, FAILED))
    const failed = await page()
    // A failed check is nobody's business but the candidate's.
    assert.isNull(failed.inertiaProps.application.identity)
    assert.notInclude(JSON.stringify(failed.inertiaProps), 'document_expired')

    await send(client, mock.finish(check.providerSessionId!, VERIFIED))
    const verified = await page()
    assert.equal(verified.inertiaProps.application.identity.name, 'matches')

    const other = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(stranger)
    other.assertStatus(404)
  })

  test('a check of today does not vouch for the name on an older application', async ({
    client,
    assert,
  }) => {
    const { company } = await createCompany()
    const user = await createUser('Bogdan Marin')
    const application = await createApplication(await createJob(company), user)
    user.fullName = 'Ana Pop'
    await user.save()
    const { check } = await start(client, user)
    await send(client, mock.finish(check.providerSessionId!, VERIFIED))

    assert.deepInclude(await identityBadgeFor(user.id), { name: 'matches' })
    assert.deepInclude(await identityBadgeFor(user.id, application.candidateName), {
      name: 'differs',
    })
  })

  test('an advert can ask for a check and never requires it', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    const advert = {
      title: job.title,
      description: job.description,
      remotePolicy: 'remote',
      employmentType: 'full_time',
      seniority: 'mid',
    }
    const save = (extra: object) =>
      client
        .put(`/employer/jobs/${job.id}`)
        .json({ ...advert, ...extra })
        .withCsrfToken()
        .loginAs(owner)
        .redirects(0)
    await save({ asksIdentity: true })
    // Left out, as the form does while checks are off: the choice stays.
    await save({})

    const user = await createUser()
    const shown = await client.get(job.path).withInertia()
    shown.assertInertiaPropsContains({ job: { asksIdentity: true } })
    const apply = await client.get(`${job.path}/apply`).withInertia().loginAs(user)
    apply.assertStatus(200)
    apply.assertInertiaPropsContains({ identity: { asked: true, verified: false } })

    await save({ asksIdentity: false })
    await job.refresh()
    assert.isFalse(job.asksIdentity)
  })

  test('starting is limited to five a day', async ({ client }) => {
    const user = await createUser()
    for (let i = 0; i < 5; i++) {
      const { response } = await start(client, user)
      response.assertStatus(409)
    }
    const { response } = await start(client, user)
    response.assertStatus(302)
    response.assertFlashMessage(
      'error',
      'You have started this a few times today. Try again tomorrow.'
    )
  })

  test('needs a confirmed email address and a candidate', async ({ client, assert }) => {
    const unconfirmed = await createAnyUser({ verified: false })
    const { owner } = await createCompany()
    for (const user of [unconfirmed, owner]) {
      await client.post('/profile/identity').withCsrfToken().loginAs(user).redirects(0)
    }
    assert.lengthOf(await IdentityVerification.all(), 0)
  })

  test('a provider that does not answer leaves nothing half started', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    mock.createSession = async () => {
      throw new IdentityProviderError('down')
    }
    const response = await client
      .post('/profile/identity')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    response.assertStatus(302)
    response.assertHeader('location', '/profile')
    assert.lengthOf(await IdentityVerification.query().where('user_id', user.id), 0)
  })

  test('the scheduler finishes what a provider that was down left open', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    const read = mock.readSession.bind(mock)
    mock.readSession = async () => {
      throw new IdentityProviderError('down')
    }
    await send(client, mock.finish(check.providerSessionId!, VERIFIED))
    await check.refresh()
    assert.equal(check.status, 'verified')
    assert.isNull(check.nameMatch)
    assert.isNull(await identityBadgeFor(user.id))

    mock.readSession = read
    assert.equal(await refreshUnsettled(), 0)
    assert.equal(await refreshUnsettled(DateTime.now().plus({ minutes: 11 })), 1)
    assert.isNotNull(await identityBadgeFor(user.id))
  })

  test('deleting the account deletes the check here and at the provider', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    await send(client, mock.finish(check.providerSessionId!, VERIFIED))
    const redacted: string[] = []
    let down = true
    mock.redactSession = async (id) => {
      if (down) throw new IdentityProviderError('down')
      redacted.push(id)
    }

    await client
      .post('/account/delete')
      .form({ password: 'my-password' })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    await backgroundWorkDone()
    assert.isNull(await User.find(user.id))
    assert.lengthOf(await IdentityVerification.query().where('user_id', user.id), 0)

    // The provider was down: tried again, but not right away.
    assert.equal(await sendRedactions(), 0)
    down = false
    assert.equal(await sendRedactions(), 0)
    await db
      .from('identity_redactions')
      .update({ last_attempt_at: DateTime.now().minus({ hours: 2 }).toJSDate() })
    assert.equal(await sendRedactions(), 1)
    assert.deepEqual(redacted, [check.providerSessionId])
    assert.lengthOf(await db.from('identity_redactions'), 0)
  })

  test('the pages of the test provider are for the owner of the session', async ({
    client,
    assert,
  }) => {
    const user = await createUser()
    const { check } = await start(client, user)
    const path = `/identity/mock/${check.providerSessionId}`
    const other = await client
      .post(path)
      .json({ outcome: 'matches' })
      .withCsrfToken()
      .loginAs(await createUser())
    other.assertStatus(404)

    await client.post(path).json({ outcome: 'matches' }).withCsrfToken().loginAs(user).redirects(0)
    await backgroundWorkDone()
    await check.refresh()
    assert.equal(check.nameMatch, 'matches')
  })
})

const FAILED: Outcome = { status: 'failed', reason: 'document_expired' }

test.group('Identity checks switched off', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => swapIdentityProvider(null))

  test('nothing shows and the routes are gone', async ({ client, assert }) => {
    const { company, owner } = await createCompany()
    const job = await createJob(company)
    job.asksIdentity = true
    await job.save()
    const user = await createUser()
    const application = await createApplication(job, user)
    await IdentityVerification.create({
      userId: user.id,
      provider: 'stripe',
      reference: 'a2a5c2a0-3c50-4b7e-9d2f-0d8f5c1f0a11',
      providerSessionId: 'vs_1',
      status: 'verified',
      nameMatch: 'matches',
      verifiedAt: DateTime.now(),
    })

    const profile = await client.get('/profile').withInertia().loginAs(user)
    profile.assertInertiaPropsContains({ identity: null })
    const shown = await client.get(job.path).withInertia()
    shown.assertInertiaPropsContains({ job: { asksIdentity: false } })
    const detail = await client
      .get(`/employer/applications/${application.id}`)
      .withInertia()
      .loginAs(owner)
    assert.isNull(detail.inertiaProps.application.identity)
    assert.isFalse(detail.inertiaProps.job.asksIdentity)

    const started = await client.post('/profile/identity').withCsrfToken().loginAs(user)
    started.assertStatus(404)
    const webhook = await client.post('/webhooks/identity/stripe').json({})
    webhook.assertStatus(404)
  })

  test('a badge of the test provider does not count with a real one', async ({ assert }) => {
    const user = await createUser()
    await IdentityVerification.create({
      userId: user.id,
      provider: 'mock',
      reference: 'a2a5c2a0-3c50-4b7e-9d2f-0d8f5c1f0a12',
      providerSessionId: 'mock_1',
      status: 'verified',
      nameMatch: 'matches',
      verifiedAt: DateTime.now(),
    })
    const mock = new MockIdentity({ secret: 'test' })
    const restore = swapIdentityProvider(mock)
    assert.isNotNull(await identityBadgeFor(user.id))
    restore()

    const restoreOther = swapIdentityProvider(
      Object.assign(Object.create(mock), { name: 'stripe', label: 'Stripe' })
    )
    assert.isNull(await identityBadgeFor(user.id))
    restoreOther()
  })
})

test.group('Identity configuration', () => {
  const config = { inProduction: true, mockAllowed: false }

  test('the test provider needs a clear yes in production', ({ assert }) => {
    assert.throws(() => providerFromConfig({ ...config, name: 'mock' }), /IDENTITY_MOCK_IN/)
    assert.equal(providerFromConfig({ ...config, name: 'mock', mockAllowed: true })?.name, 'mock')
    assert.equal(providerFromConfig({ ...config, name: 'mock', inProduction: false })?.name, 'mock')
  })

  test('unknown names and missing keys stop the start', ({ assert }) => {
    assert.isNull(providerFromConfig({ ...config, name: undefined }))
    assert.throws(() => providerFromConfig({ ...config, name: 'constructor' }), /known are/)
    assert.throws(() => providerFromConfig({ ...config, name: 'stripe' }), /STRIPE_SECRET_KEY/)
  })
})
