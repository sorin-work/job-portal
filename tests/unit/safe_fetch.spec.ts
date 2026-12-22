import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import https from 'node:https'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getActiveTestOrFail, test } from '@japa/runner'
import {
  SafeFetchError,
  createSafeFetch,
  safeFetch,
  type SafeFetchParts,
  type SafeRequest,
} from '#services/safe_fetch'

/** A certificate for models.test, made for this run and trusted by nobody else. */
let key = ''
let cert = ''

function makeCertificate() {
  const folder = mkdtempSync(join(tmpdir(), 'safe-fetch-'))
  const [keyFile, certFile] = [join(folder, 'key.pem'), join(folder, 'cert.pem')]
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'],
      ...['-keyout', keyFile, '-out', certFile, '-days', '2', '-subj', '/CN=models.test'],
      ...['-addext', 'subjectAltName=DNS:models.test'],
    ],
    { stdio: 'ignore' }
  )
  key = readFileSync(keyFile, 'utf8')
  cert = readFileSync(certFile, 'utf8')
  rmSync(folder, { recursive: true })
}

type Seen = { url: string; method: string; headers: IncomingMessage['headers']; body: string }

async function server(reply: (seen: Seen, response: ServerResponse) => void) {
  const seen: Seen[] = []
  const listening = https.createServer({ key, cert }, async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const { url, method, headers } = request
    const item = { url: url!, method: method!, headers, body: Buffer.concat(chunks).toString() }
    seen.push(item)
    reply(item, response)
  })
  await new Promise<void>((done) => listening.listen(0, '127.0.0.1', done))
  getActiveTestOrFail().cleanup(async () => {
    listening.closeAllConnections()
    await new Promise((done) => listening.close(done))
  })
  return { seen, port: (listening.address() as AddressInfo).port }
}

const found = (...addresses: string[]) =>
  addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))

/** This machine, and nothing else, stands for the public internet. */
const here = (parts: SafeFetchParts = {}) =>
  createSafeFetch({
    lookup: async () => found('127.0.0.1'),
    isAllowed: (address) => address === '127.0.0.1',
    ca: cert,
    ...parts,
  })

const limits: SafeRequest = { timeoutMs: 1500, maxBytes: 1000 }

async function refusal(work: Promise<unknown>): Promise<SafeFetchError> {
  const error = await work.then(
    () => null,
    (reason) => reason
  )
  if (!(error instanceof SafeFetchError)) throw new Error(`Expected a SafeFetchError, got ${error}`)
  return error
}

test.group('safeFetch', (group) => {
  group.setup(makeCertificate)

  test('sends a request and returns the answer', async ({ assert }) => {
    const { seen, port } = await server((_, response) => {
      response.writeHead(201, { 'x-request-id': '7' }).end('{"ok":true}')
    })
    const answer = await here()(`https://models.test:${port}/v1/chat?x=1`, {
      ...limits,
      method: 'POST',
      headers: { 'authorization': 'Bearer abc', 'content-type': 'application/json' },
      body: '{"text":"Grüße"}',
    })
    assert.equal(answer.status, 201)
    assert.equal(answer.text, '{"ok":true}')
    assert.equal(answer.headers.get('X-Request-Id'), '7')
    assert.equal(seen[0].url, '/v1/chat?x=1')
    assert.equal(seen[0].method, 'POST')
    assert.equal(seen[0].body, '{"text":"Grüße"}')
    assert.equal(seen[0].headers.host, `models.test:${port}`)
    assert.equal(seen[0].headers.authorization, 'Bearer abc')
    assert.equal(seen[0].headers['accept-encoding'], 'identity')
  })

  test('a caller cannot pretend to ask for another host', async ({ assert }) => {
    const { seen, port } = await server((_, response) => response.end())
    await here()(`https://models.test:${port}/`, { ...limits, headers: { host: 'internal' } })
    assert.equal(seen[0].headers.host, `models.test:${port}`)
  })

  test('the name is looked up once, and the checked address is used', async ({ assert }) => {
    const { seen, port } = await server((_, response) => response.end('here'))
    let lookups = 0
    const checked: string[] = []
    const rebinding = here({
      // Harmless when it is checked, and something else for anyone who asks again.
      lookup: async () => found(lookups++ === 0 ? '127.0.0.1' : '127.0.0.2'),
      isAllowed: (address) => {
        checked.push(address)
        return address === '127.0.0.1'
      },
    })
    const { text } = await rebinding(`https://models.test:${port}/`, limits)
    assert.equal(text, 'here')
    assert.equal(lookups, 1)
    assert.deepEqual(checked, ['127.0.0.1'])
    assert.lengthOf(seen, 1)

    // The second request is checked again, on a connection of its own.
    const second = await refusal(rebinding(`https://models.test:${port}/`, limits))
    assert.equal(second.reason, 'address')
    assert.lengthOf(seen, 1)
  })

  test('a name that leads to {$self} is refused before anything is sent')
    .with([
      ['127.0.0.1'],
      ['10.0.0.5'],
      ['169.254.169.254'],
      ['::1'],
      ['::ffff:127.0.0.1'],
      ['fd00:ec2::254'],
      // One of several is enough.
      ['93.184.216.34', '127.0.0.1'],
      ['93.184.216.34', '::1'],
      [],
    ])
    .run(async ({ assert }, addresses) => {
      const { seen, port } = await server((_, response) => response.end())
      const guarded = createSafeFetch({ lookup: async () => found(...addresses), ca: cert })
      const error = await refusal(guarded(`https://models.test:${port}/`, limits))
      assert.equal(error.reason, 'address')
      for (const address of addresses) assert.notInclude(error.message, address)
      assert.lengthOf(seen, 0)
    })

  test('{$self} is refused as it is written')
    .with([
      'http://models.test/',
      'ftp://models.test/',
      'https://user:pass@models.test/',
      'nonsense',
      'https://127.0.0.1/',
      'https://127.1/',
      'https://2130706433/',
      'https://[::1]/',
      'https://[::ffff:10.0.0.1]/',
      'https://169.254.169.254/latest/meta-data/',
      'https://localhost/',
      'https://localhost./',
    ])
    .run(async ({ assert }, address) => {
      const error = await refusal(safeFetch(address, limits))
      assert.equal(error.reason, 'address')
    })

  test('an unknown name sounds like a private one', async ({ assert }) => {
    const failing = (code: string) =>
      here({
        lookup: async () => {
          throw Object.assign(new Error(`${code} db.internal`), { code })
        },
      })
    const unknown = await refusal(failing('ENOTFOUND')('https://db.internal/', limits))
    const hidden = await refusal(
      here({ lookup: async () => found('10.0.0.1') })('https://db.internal/', limits)
    )
    assert.equal(unknown.reason, 'address')
    assert.equal(unknown.message, hidden.message)
    const later = await refusal(failing('EAI_AGAIN')('https://db.internal/', limits))
    assert.equal(later.reason, 'unreachable')
  })

  test('redirects are handed back, not followed', async ({ assert }) => {
    const { seen, port } = await server((_, response) => {
      response.writeHead(302, { location: 'https://127.0.0.1/secret' }).end()
    })
    const answer = await here()(`https://models.test:${port}/`, limits)
    assert.equal(answer.status, 302)
    assert.lengthOf(seen, 1)
  })

  test('the certificate has to be for the name', async ({ assert }) => {
    const { seen, port } = await server((_, response) => response.end())
    const wrongName = await refusal(here()(`https://other.test:${port}/`, limits))
    assert.equal(wrongName.reason, 'unreachable')
    const untrusted = await refusal(here({ ca: undefined })(`https://models.test:${port}/`, limits))
    assert.equal(untrusted.reason, 'unreachable')
    assert.lengthOf(seen, 0)
  })

  test('an answer that is too large is given up on', async ({ assert }) => {
    const { port } = await server((_, response) => {
      const more = () => {
        while (!response.destroyed && response.write('x'.repeat(500)));
        if (!response.destroyed) response.once('drain', more)
      }
      more()
    })
    const error = await refusal(here()(`https://models.test:${port}/`, limits))
    assert.equal(error.reason, 'too_large')
  })

  test('one deadline covers {$self}')
    .with(['the lookup', 'the headers', 'a trickling body'] as const)
    .run(async ({ assert }, part) => {
      const { port } = await server((_, response) => {
        if (part === 'the headers') return
        const timer = setInterval(() => response.write('.'), 50)
        response.on('close', () => clearInterval(timer))
      })
      const slow = here(part === 'the lookup' ? { lookup: () => new Promise(() => {}) } : {})
      const started = performance.now()
      const error = await refusal(
        slow(`https://models.test:${port}/`, { ...limits, timeoutMs: 300 })
      )
      assert.equal(error.reason, 'timeout')
      assert.isBelow(performance.now() - started, 1200)
    })

  test('a closed port and a connection that breaks off are unreachable', async ({ assert }) => {
    const closed = await refusal(here()('https://models.test:1/', limits))
    assert.equal(closed.reason, 'unreachable')
    assert.include(closed.message, 'ECONNREFUSED')

    const { port } = await server((_, response) => {
      response.writeHead(200, { 'content-length': '500' })
      response.write('half')
      setTimeout(() => response.destroy(), 20)
    })
    const broken = await refusal(here()(`https://models.test:${port}/`, limits))
    assert.equal(broken.reason, 'unreachable')
  })

  test('something that does not speak TLS is unreachable', async ({ assert }) => {
    const plain = createServer((socket) => {
      socket.on('error', () => {}).resume()
      socket.end('HTTP/1.1 200 OK\r\n\r\nhello')
    })
    await new Promise<void>((done) => plain.listen(0, '127.0.0.1', done))
    getActiveTestOrFail().cleanup(() => new Promise<void>((done) => plain.close(() => done())))
    const { port } = plain.address() as AddressInfo
    const error = await refusal(here()(`https://models.test:${port}/`, limits))
    assert.equal(error.reason, 'unreachable')
    assert.notInclude(error.message, 'hello')
  })
})
