import { test } from '@japa/runner'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import testUtils from '@adonisjs/core/services/test_utils'
import env from '#start/env'
import IdentityVerification from '#models/identity_verification'
import PersonaIdentity from '#services/identity/persona'
import { IdentityProviderError, WebhookRejected } from '#services/identity/provider'
import { sign } from '#services/identity/signature'
import { swapIdentityProvider } from '#services/identity/registry'
import { backgroundWorkDone } from '#services/identity/background'
import { identityBadgeFor, startVerification } from '#services/identity/verification_service'
import { createUser } from '#tests/helpers'

/**
 * The adapter against a local server that answers with the shapes of
 * Persona's documentation. None of this has talked to Persona itself.
 */
const SECRET = 'wbhsec_test'
const ID = 'inq_ABC123'
const LINK = 'https://withpersona.com/verify?code=us1-abc'

type Seen = { call: string; headers: IncomingMessage['headers']; body: any; query: URLSearchParams }
type Answer = [number, unknown] | 'hang'

const inquiry = (status: string, changes: { attributes?: object; included?: object[] } = {}) => ({
  data: {
    type: 'inquiry',
    id: ID,
    attributes: { status, 'redacted-at': null, ...changes.attributes },
  },
  included: changes.included ?? [],
})
const governmentId = (status: string, first: string | null, last: string | null) => ({
  type: 'verification/government-id',
  id: 'ver_1',
  attributes: { status, 'name-first': first, 'name-last': last },
})
const withLink = (answer: ReturnType<typeof inquiry>, link: string | null = LINK) => ({
  ...answer,
  meta: { 'session-token': null, 'one-time-link': link, 'one-time-link-short': null },
})

const event = (name: string, id = ID) =>
  JSON.stringify({
    data: {
      type: 'event',
      id: 'evt_1',
      attributes: {
        name,
        'payload': { data: { type: 'inquiry', id, attributes: {} } },
        'created-at': '2026-12-22T10:00:00.000Z',
      },
    },
  })
const now = () => Math.floor(Date.now() / 1000)
const set = (body: string, at = now(), secret = SECRET) => `t=${at},v1=${sign(body, secret, at)}`

let answers: Answer[] = []
let seen: Seen[] = []
let baseUrl = ''

async function fakePersona() {
  const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    let body = ''
    for await (const chunk of request) body += chunk
    const url = new URL(request.url!, 'http://local')
    seen.push({
      call: `${request.method} ${url.pathname}`,
      headers: request.headers,
      body: body ? JSON.parse(body) : null,
      query: url.searchParams,
    })
    const answer = answers.shift() ?? [500, {}]
    if (answer === 'hang') return
    response.writeHead(answer[0], { 'content-type': 'application/json' })
    response.end(JSON.stringify(answer[1]))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return () => {
    server.closeAllConnections()
    server.close()
  }
}

const persona = (options: { completedIsVerified?: boolean } = {}) =>
  new PersonaIdentity({
    apiKey: 'persona_test',
    templateId: 'itmpl_1',
    webhookSecret: SECRET,
    baseUrl,
    timeoutMs: 300,
    ...options,
  })

const reset = () => {
  answers = []
  seen = []
}

test.group('Persona: calls', (group) => {
  group.setup(fakePersona)
  group.each.setup(reset)

  test('creates an inquiry without an account or anything about the person', async ({ assert }) => {
    answers = [[201, withLink(inquiry('created'))]]
    const result = await persona().createSession({
      reference: '7d9f',
      returnUrl: 'https://jobs.example.com/profile/identity/return',
    })

    assert.deepEqual(result, { sessionId: ID, url: LINK })
    const [{ call, headers, body }] = seen
    assert.equal(call, 'POST /api/v1/inquiries')
    assert.equal(headers.authorization, 'Bearer persona_test')
    assert.equal(headers['persona-version'], '2026-09-29')
    assert.equal(headers['idempotency-key'], '7d9f')
    assert.deepEqual(body, {
      data: {
        attributes: {
          'inquiry-template-id': 'itmpl_1',
          'redirect-uri': 'https://jobs.example.com/profile/identity/return',
          'note': '7d9f',
        },
      },
      meta: { 'auto-create-account': false, 'auto-create-one-time-link': true },
    })
  })

  test('asks for the status and the name on the document, nothing else', async ({ assert }) => {
    answers = [[200, inquiry('approved', { included: [governmentId('passed', 'ANA', 'POP')] })]]
    assert.deepEqual(await persona().readSession(ID), {
      status: 'verified',
      reason: null,
      name: { first: 'ANA', last: 'POP' },
      url: null,
    })
    assert.deepEqual(Object.fromEntries(seen[0].query), {
      'include': 'verifications',
      'fields[inquiry]': 'status,redacted-at',
      'fields[verification]': 'status',
      'fields[verification/government-id]': 'status,name-first,name-last',
      'fields[verification/government-id-nfc]': 'status,name-first,name-last',
    })
  })

  test('takes no name from {0}')
    .with([
      ['a check that failed', { included: [governmentId('failed', 'Ana', 'Pop')] }],
      ['a check without a name', { included: [governmentId('passed', null, '')] }],
      [
        'the fields the person can edit',
        {
          attributes: { fields: { 'name-first': { value: 'Ana' }, 'name-last': { value: 'Pop' } } },
        },
      ],
      [
        'another kind of check',
        { included: [{ ...governmentId('passed', 'Ana', 'Pop'), type: 'verification/database' }] },
      ],
      [
        'a deleted inquiry',
        {
          attributes: { 'redacted-at': '2026-12-22T10:00:00Z' },
          included: [governmentId('passed', 'Ana', 'Pop')],
        },
      ],
    ] as Array<[string, Parameters<typeof inquiry>[1]]>)
    .run(async ({ assert }, [, changes]) => {
      answers = [[200, inquiry('approved', changes)]]
      const state = await persona().readSession(ID)
      assert.equal(state.status, 'verified')
      assert.isNull(state.name)
    })

  test('knows what the states mean', async ({ assert }) => {
    const expected = {
      created: 'pending',
      pending: 'pending',
      completed: 'processing',
      needs_review: 'processing',
      approved: 'verified',
      declined: 'failed',
      failed: 'failed',
      expired: 'expired',
    }
    for (const [theirs, ours] of Object.entries(expected)) {
      answers = [[200, inquiry(theirs)]]
      const { status } = await persona().readSession(ID)
      assert.equal(status, ours, theirs)
    }
    answers = [[200, inquiry('completed')]]
    const lenient = await persona({ completedIsVerified: true }).readSession(ID)
    assert.equal(lenient.status, 'verified')

    answers = [[404, {}]]
    const gone = await persona().readSession(ID)
    assert.equal(gone.status, 'cancelled')
    answers = [[200, inquiry('something_new')]]
    await assert.rejects(() => persona().readSession(ID), /does not know/)
  })

  test('deletes, also when that has happened already', async ({ assert }) => {
    answers = [[200, inquiry('approved')]]
    await persona().redactSession(ID)
    assert.equal(seen[0].call, `DELETE /api/v1/inquiries/${ID}`)

    answers = [[404, {}]]
    await persona().redactSession(ID)
    answers = [
      [422, {}],
      [200, inquiry('approved', { attributes: { 'redacted-at': '2026-12-22T10:00:00Z' } })],
    ]
    await persona().redactSession(ID)

    answers = [
      [422, {}],
      [200, inquiry('approved')],
    ]
    await assert.rejects(() => persona().redactSession(ID), 'persona: status 422')
    answers = [[503, {}]]
    await assert.rejects(() => persona().redactSession(ID), 'persona: status 503')
  })

  test('errors carry a status and never the text', async ({ assert }) => {
    answers = [[400, { errors: [{ title: 'Bad request', details: 'Ana Pop, 1990-01-01' }] }]]
    try {
      await persona().readSession(ID)
      assert.fail('should have thrown')
    } catch (error) {
      assert.instanceOf(error, IdentityProviderError)
      assert.equal(error.message, 'persona: status 400')
    }
    answers = ['hang']
    await assert.rejects(() => persona().readSession(ID), 'persona: no answer (TimeoutError)')
  })
})

test.group('Persona: webhook signatures', () => {
  const body = event('inquiry.approved')
  const parse = (header?: string) =>
    persona().parseWebhook(body, header === undefined ? {} : { 'persona-signature': header })

  test('accepts a good one, also while the secret is being replaced', ({ assert }) => {
    const expected = { sessionId: ID, status: 'verified', reason: null } as const
    assert.deepEqual(parse(set(body)), expected)
    // Each set has its own time.
    assert.deepEqual(parse(`${set(body, now() - 2, 'new secret')} ${set(body)}`), expected)
    assert.deepEqual(parse(`${set(body)} ${set(body, now() - 2, 'new secret')}`), expected)
  })

  test('refuses {0}')
    .with([
      ['none', undefined],
      ['an empty one', ''],
      ['another secret', set(body, now(), 'other')],
      ['an old one', set(body, now() - 301)],
      ['another body', set(body + ' ')],
      ['the time of one set with the signature of another', `t=${now()} ${set(body, 1).slice(4)}`],
    ] as Array<[string, string | undefined]>)
    .run(({ assert }, [, header]) => {
      try {
        parse(header)
      } catch (error) {
        assert.instanceOf(error, WebhookRejected)
        return
      }
      assert.fail('should have thrown')
    })

  test('knows what the events mean', ({ assert }) => {
    const statusOf = (name: string) => {
      const raw = event(name)
      return persona().parseWebhook(raw, { 'persona-signature': set(raw) })?.status ?? null
    }
    assert.equal(statusOf('inquiry.completed'), 'processing')
    assert.equal(statusOf('inquiry.marked-for-review'), 'processing')
    assert.equal(statusOf('inquiry.declined'), 'failed')
    assert.equal(statusOf('inquiry.failed'), 'failed')
    assert.equal(statusOf('inquiry.expired'), 'expired')
    for (const name of ['created', 'started', 'redacted', 'transitioned']) {
      assert.isNull(statusOf(`inquiry.${name}`))
    }
  })
})

test.group('Persona: a whole check', (group) => {
  group.setup(fakePersona)
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    reset()
    return swapIdentityProvider(persona())
  })

  const send = async (name: string) => {
    const body = event(name)
    const response = await fetch(
      `http://${env.get('HOST')}:${env.get('PORT')}/webhooks/identity/persona`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'persona-signature': set(body) },
        body,
      }
    )
    await backgroundWorkDone()
    return response.status
  }
  const checksOf = async (userId: number) => {
    const checks = await IdentityVerification.query().where('user_id', userId).orderBy('id')
    return checks.map((check) => check.status)
  }

  test('there is a badge after "approved", not after "completed"', async ({ assert }) => {
    const user = await createUser({ fullName: 'Ana Pop' })
    answers = [[201, withLink(inquiry('created'))]]
    assert.equal(await startVerification(user, persona()), LINK)

    assert.equal(await send('inquiry.completed'), 200)
    assert.isNull(await identityBadgeFor(user.id))

    answers = [[200, inquiry('approved', { included: [governmentId('passed', 'ANA', 'POP')] })]]
    assert.equal(await send('inquiry.approved'), 200)
    assert.deepInclude(await identityBadgeFor(user.id), { name: 'matches' })
  })

  test('an unfinished inquiry goes on with a new link', async ({ assert }) => {
    const user = await createUser()
    answers = [
      [201, withLink(inquiry('created'))],
      [200, inquiry('pending')],
      [200, withLink(inquiry('pending'), `${LINK}-2`)],
    ]
    await startVerification(user, persona())
    assert.equal(await startVerification(user, persona()), `${LINK}-2`)
    assert.equal(seen[2].call, `POST /api/v1/inquiries/${ID}/generate-one-time-link`)
    assert.deepEqual(await checksOf(user.id), ['pending'])
  })

  test('trying again after a refusal starts a new inquiry', async ({ assert }) => {
    const user = await createUser()
    answers = [[201, withLink(inquiry('created'))]]
    await startVerification(user, persona())
    await send('inquiry.declined')
    assert.deepEqual(await checksOf(user.id), ['failed'])

    const second = withLink(inquiry('created'))
    second.data.id = 'inq_SECOND'
    answers = [
      [200, inquiry('declined')],
      [201, second],
    ]
    assert.equal(await startVerification(user, persona()), LINK)
    assert.deepEqual(await checksOf(user.id), ['cancelled', 'pending'])
  })
})
