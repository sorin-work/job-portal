import { test } from '@japa/runner'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import StripeIdentity from '#services/identity/stripe'
import { IdentityProviderError, WebhookRejected } from '#services/identity/provider'
import { sign } from '#services/identity/signature'
import { swapIdentityProvider } from '#services/identity/registry'
import { backgroundWorkDone } from '#services/identity/background'
import { identityBadgeFor } from '#services/identity/verification_service'
import testUtils from '@adonisjs/core/services/test_utils'
import env from '#start/env'
import { createUser } from '#tests/helpers'

const appUrl = () => `http://${env.get('HOST')}:${env.get('PORT')}`

/**
 * The adapter against a local server that answers with the payloads of
 * Stripe's documentation. None of this has talked to Stripe itself.
 */
const SECRET = 'whsec_test'

type Seen = { method: string; url: string; headers: IncomingMessage['headers']; body: string }
type Answer = [number, unknown] | 'hang'

const session = (changes: object = {}) => ({
  id: 'vs_1NuN4zLkdIwHu7ixleE6HvkI',
  object: 'identity.verification_session',
  client_secret: 'vs_secret',
  created: 1695680197,
  last_error: null,
  last_verification_report: null,
  livemode: false,
  metadata: {},
  options: { document: { require_matching_selfie: true } },
  redaction: null,
  status: 'requires_input',
  type: 'document',
  url: 'https://verify.stripe.com/start/test_abc',
  ...changes,
})

function signed(body: string, at = Math.floor(Date.now() / 1000), secret = SECRET) {
  return { 'stripe-signature': `t=${at},v1=${sign(body, secret, at)}` }
}

const event = (type: string, object: object) =>
  JSON.stringify({
    id: 'evt_1',
    object: 'event',
    api_version: '2026-12-16.endive',
    created: 1695680200,
    type: `identity.verification_session.${type}`,
    data: { object },
  })

test.group('Stripe Identity: calls', (group) => {
  let answers: Answer[] = []
  let seen: Seen[] = []
  let stripe: StripeIdentity

  group.setup(async () => {
    const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
      let body = ''
      for await (const chunk of request) body += chunk
      seen.push({ method: request.method!, url: request.url!, headers: request.headers, body })
      const answer = answers.shift() ?? [500, {}]
      if (answer === 'hang') return
      response.writeHead(answer[0], { 'content-type': 'application/json' })
      response.end(JSON.stringify(answer[1]))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    stripe = new StripeIdentity({
      secretKey: 'sk_test_local',
      webhookSecret: SECRET,
      baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      timeoutMs: 300,
    })
    return () => {
      server.closeAllConnections()
      server.close()
    }
  })
  group.each.setup(() => {
    answers = []
    seen = []
  })

  test('creates a session with a selfie check and an idempotency key', async ({ assert }) => {
    answers = [[200, session()]]
    const result = await stripe.createSession({
      reference: '7d9f',
      returnUrl: 'https://jobs.example.com/profile/identity/return',
    })

    assert.deepEqual(result, {
      sessionId: 'vs_1NuN4zLkdIwHu7ixleE6HvkI',
      url: 'https://verify.stripe.com/start/test_abc',
    })
    const [call] = seen
    assert.equal(`${call.method} ${call.url}`, 'POST /v1/identity/verification_sessions')
    assert.equal(call.headers.authorization, 'Bearer sk_test_local')
    assert.equal(call.headers['stripe-version'], '2026-12-16.endive')
    assert.equal(call.headers['idempotency-key'], '7d9f')
    assert.include(call.headers['content-type']!, 'application/x-www-form-urlencoded')
    assert.deepEqual(Object.fromEntries(new URLSearchParams(call.body)), {
      'type': 'document',
      'options[document][require_matching_selfie]': 'true',
      'return_url': 'https://jobs.example.com/profile/identity/return',
      'client_reference_id': '7d9f',
    })
  })

  test('reads the name of a verified session and nothing else about it', async ({ assert }) => {
    answers = [
      [
        200,
        session({
          status: 'verified',
          url: null,
          verified_outputs: {
            first_name: 'Jenny',
            last_name: 'Rosen',
            address: { line1: '1234 Main St.', city: 'San Francisco', country: 'US' },
            id_number_type: null,
          },
        }),
      ],
    ]
    assert.deepEqual(await stripe.readSession('vs_1'), {
      status: 'verified',
      reason: null,
      name: { first: 'Jenny', last: 'Rosen' },
      url: null,
    })
    assert.equal(
      decodeURIComponent(seen[0].url),
      '/v1/identity/verification_sessions/vs_1?expand[]=verified_outputs'
    )
    assert.equal(seen[0].method, 'GET')
  })

  test('tells an untouched session from a failed one and a redacted one', async ({ assert }) => {
    answers = [
      [200, session()],
      [200, session({ last_error: { code: 'document_expired', reason: 'Expired.' } })],
      [200, session({ last_error: { code: 'brand_new_code', reason: '?' } })],
      [
        200,
        session({
          status: 'verified',
          url: null,
          redaction: { status: 'redacted' },
          verified_outputs: { first_name: '[redacted]', last_name: '[redacted]' },
        }),
      ],
    ]
    const url = 'https://verify.stripe.com/start/test_abc'
    assert.deepEqual(await stripe.readSession('vs_1'), {
      status: 'pending',
      reason: null,
      name: null,
      url,
    })
    assert.deepEqual(await stripe.readSession('vs_1'), {
      status: 'failed',
      reason: 'document_expired',
      name: null,
      url,
    })
    assert.deepInclude(await stripe.readSession('vs_1'), { reason: 'other' })
    assert.deepInclude(await stripe.readSession('vs_1'), { name: null })
  })

  test('a session the account does not know counts as cancelled', async ({ assert }) => {
    answers = [[404, { error: { code: 'resource_missing', type: 'invalid_request_error' } }]]
    assert.deepInclude(await stripe.readSession('vs_1'), { status: 'cancelled', url: null })
  })

  test('redacts, and accepts that it happened before', async ({ assert }) => {
    answers = [[200, session({ redaction: { status: 'processing' }, status: 'canceled' })]]
    await stripe.redactSession('vs_1')
    assert.equal(seen[0].url, '/v1/identity/verification_sessions/vs_1/redact')

    answers = [
      [400, { error: { type: 'invalid_request_error' } }],
      [200, session({ redaction: { status: 'redacted' } })],
    ]
    await stripe.redactSession('vs_1')

    answers = [[404, { error: { code: 'resource_missing' } }]]
    await stripe.redactSession('vs_1')

    // Still processing: has to be tried again later.
    answers = [
      [400, { error: { type: 'invalid_request_error' } }],
      [200, session({ status: 'processing' })],
    ]
    await assert.rejects(() => stripe.redactSession('vs_1'))
  })

  test('from the button to the badge, with the body signed as it was sent', async ({
    client,
    assert,
  }) => {
    const rollback = await testUtils.db().withGlobalTransaction()
    const restore = swapIdentityProvider(stripe)
    try {
      const user = await createUser({ fullName: 'Jenny Rosen' })
      answers = [[200, session()]]
      const started = await client
        .post('/profile/identity')
        .header('x-inertia', 'true')
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
      started.assertStatus(409)
      started.assertHeader('x-inertia-location', 'https://verify.stripe.com/start/test_abc')

      // Pretty printed with an empty string and an escaped letter: parsing
      // and printing it again would give other bytes.
      const verified = session({ status: 'verified', url: null, client_reference_id: '' })
      const body = JSON.stringify(JSON.parse(event('verified', verified)), null, 2).replace(
        '"evt_1"',
        '"evt_\\u0031"'
      )
      answers = [
        [200, { ...verified, verified_outputs: { first_name: 'Jenny', last_name: 'Rosen' } }],
      ]
      const response = await fetch(`${appUrl()}/webhooks/identity/stripe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8', ...signed(body) },
        body,
      })
      assert.equal(response.status, 200)
      await backgroundWorkDone()
      assert.deepInclude(await identityBadgeFor(user.id), { name: 'matches' })
    } finally {
      restore()
      await rollback()
    }
  })

  test('errors carry the code, not what the person entered', async ({ assert }) => {
    answers = [
      [400, { error: { code: 'parameter_invalid', message: 'Jenny Rosen is not valid' } }],
      'hang',
    ]
    for (const expected of ['stripe: status 400, parameter_invalid', 'stripe: no answer']) {
      try {
        await stripe.readSession('vs_1')
        assert.fail('should have thrown')
      } catch (error) {
        assert.instanceOf(error, IdentityProviderError)
        assert.include(error.message, expected)
        assert.notInclude(error.message, 'Jenny')
      }
    }
  })
})

test.group('Stripe Identity: webhook signatures', () => {
  const stripe = new StripeIdentity({ secretKey: 'sk_test_local', webhookSecret: SECRET })
  const body = event('processing', session({ status: 'processing' }))
  const now = () => Math.floor(Date.now() / 1000)

  test('matches a signature computed by hand', ({ assert }) => {
    // printf '1700000000.{}' | openssl dgst -sha256 -hmac whsec_test
    assert.equal(
      sign('{}', SECRET, 1700000000),
      '35495024f4ef3f94e5a93e22221544c4b75e9a42300cd965ab81cb85cd994e91'
    )
  })

  test('accepts a good one, also next to others', ({ assert }) => {
    const expected = { sessionId: session().id, status: 'processing', reason: null } as const
    assert.deepEqual(stripe.parseWebhook(body, signed(body)), expected)

    const at = now()
    const header = `t=${at},v1=${sign(body, 'old secret', at)},v1=${sign(body, SECRET, at)},v0=ff,destination=we_1`
    assert.deepEqual(stripe.parseWebhook(body, { 'stripe-signature': header }), expected)
  })

  test('refuses {0}')
    .with([
      ['none', () => ({})],
      ['an empty one', () => ({ 'stripe-signature': '' })],
      ['another secret', () => signed(body, now(), 'whsec_other')],
      ['an old one', () => signed(body, now() - 301)],
      ['one from the future', () => signed(body, now() + 301)],
      ['only the v0 scheme', () => ({ 'stripe-signature': `t=1,v0=${sign(body, SECRET, 1)}` })],
      ['another body', () => signed(body + ' ')],
      [
        'a changed timestamp',
        () => ({ 'stripe-signature': `t=${now()},v1=${sign(body, SECRET, now() - 900)}` }),
      ],
    ] as Array<[string, () => Record<string, string>]>)
    .run(({ assert }, [, headers]) => {
      try {
        stripe.parseWebhook(body, headers())
      } catch (error) {
        assert.instanceOf(error, WebhookRejected)
        return
      }
      assert.fail('should have thrown')
    })

  test('knows what the events mean', ({ assert }) => {
    const parse = (type: string, object: object) => {
      const raw = event(type, object)
      return stripe.parseWebhook(raw, signed(raw))
    }
    assert.equal(parse('verified', session({ status: 'verified' }))?.status, 'verified')
    assert.equal(parse('canceled', session({ status: 'canceled' }))?.status, 'cancelled')
    assert.deepInclude(
      parse('requires_input', session({ last_error: { code: 'selfie_face_mismatch' } }))!,
      { status: 'failed', reason: 'face_mismatch' }
    )
    assert.isNull(parse('created', session()))
    assert.isNull(parse('redacted', session()))
  })
})
