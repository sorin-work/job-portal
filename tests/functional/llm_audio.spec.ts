import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getActiveTestOrFail, test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import env from '#start/env'
import LlmAssignment from '#models/llm_assignment'
import LlmConnection from '#models/llm_connection'
import type { LlmPageKind, LlmPurpose } from '#domain/llm'
import { speak, transcribe } from '#services/llm/audio'
import { encryptKey } from '#services/llm/connections'
import { LlmFailed, LlmUnavailable, llmAvailable } from '#services/llm/index'
import { createUser } from '#tests/helpers'

type Reply = { status?: number; type?: string; body: string | Buffer }

/** A server for sound on this machine. */
async function soundServer(...replies: Reply[]) {
  const seen: Array<{ url: string; headers: IncomingHttpHeaders; body: string }> = []
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const body = Buffer.concat(chunks).toString('latin1')
    seen.push({ url: request.url!, headers: request.headers, body })
    const reply = replies.shift() ?? { status: 418, body: 'No reply queued' }
    response.writeHead(reply.status ?? 200, { 'content-type': reply.type ?? 'application/json' })
    response.end(reply.body)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  getActiveTestOrFail().cleanup(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  return { seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` }
}

async function connect(
  baseUrl: string,
  purposes: LlmPurpose[],
  options: { kind?: LlmPageKind; voice?: string; enabled?: boolean } = {}
) {
  const connection = await LlmConnection.create({
    name: `Sound ${purposes.join()}`,
    kind: options.kind ?? 'openai_compatible',
    baseUrl,
    model: 'whisper/large',
    apiKey: encryptKey('sk-test-0123456789'),
    timeoutSeconds: 5,
    thinkingTokens: 0,
    voice: options.voice ?? null,
    enabled: options.enabled ?? true,
  })
  for (const purpose of purposes) {
    await LlmAssignment.create({ purpose, connectionId: connection.id })
  }
  return connection
}

const recording = {
  bytes: Buffer.from('the sound'),
  fileName: 'answer.webm',
  contentType: 'audio/webm',
}
const failure = async (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error) => error as LlmFailed
  )

test.group('Models for sound', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a recording goes as a form with the file and the model', async ({ assert }) => {
    const server = await soundServer({ body: JSON.stringify({ text: ' Hello there. ' }) })
    await connect(server.url, ['transcription'])
    const said = await transcribe(recording)
    assert.equal(said.text, 'Hello there.')
    assert.equal(said.model, 'whisper/large')

    const [{ url, headers, body }] = server.seen
    assert.equal(url, '/v1/audio/transcriptions')
    assert.equal(headers.authorization, 'Bearer sk-test-0123456789')
    assert.match(headers['content-type']!, /^multipart\/form-data; boundary=/)
    assert.match(body, /name="model"\r\n\r\nwhisper\/large\r\n/)
    assert.match(body, /name="file"; filename="answer\.webm"\r\nContent-Type: audio\/webm/)
    assert.include(body, 'the sound')
    assert.lengthOf(body.match(/form-data; name=/g)!, 2)
  })

  test('silence is an answer, and a busy server gets a second try', async ({ assert }) => {
    const server = await soundServer(
      { status: 503, body: '{"error":"loading"}' },
      { body: '{"text":""}' }
    )
    await connect(server.url, ['transcription'])
    const said = await transcribe(recording)
    assert.equal(said.text, '')
    assert.lengthOf(server.seen, 2)
  })

  test('a chat server behind the address is noticed', async ({ assert }) => {
    const server = await soundServer({ body: '{"choices":[]}' }, { body: '{"choices":[]}' })
    await connect(server.url, ['transcription', 'speech'])
    for (const work of [transcribe(recording), speak('Hello')]) {
      const error = await failure(work)
      assert.instanceOf(error, LlmFailed)
      assert.equal(error!.reason, 'setup')
    }
  })

  test('a text is read aloud by the chosen voice', async ({ assert }) => {
    const mp3 = Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3])
    const server = await soundServer({ type: 'audio/mpeg', body: mp3 })
    await connect(server.url, ['speech'], { voice: 'af_heart' })
    assert.isTrue(mp3.equals(await speak('What did you build?')))
    assert.equal(server.seen[0].url, '/v1/audio/speech')
    assert.deepEqual(JSON.parse(server.seen[0].body), {
      model: 'whisper/large',
      input: 'What did you build?',
      voice: 'af_heart',
      response_format: 'mp3',
    })
  })

  test('the default is never asked for sound', async ({ assert }) => {
    await connect('http://127.0.0.1:9/v1', ['default'])
    assert.isTrue(await llmAvailable('interview'))
    assert.isFalse(await llmAvailable('transcription'))
    assert.isFalse(await llmAvailable('speech'))
    await assert.rejects(() => transcribe(recording), LlmUnavailable as any)

    await connect('http://127.0.0.1:9/v1', ['transcription'], { enabled: false })
    assert.isFalse(await llmAvailable('transcription'))
    await connect('http://127.0.0.1:9/v1', ['speech'], { kind: 'anthropic' })
    assert.isFalse(await llmAvailable('speech'))
  })

  test('LLM_KIND=fake listens, and has no voice', async ({ assert, cleanup }) => {
    env.set('LLM_KIND', 'fake')
    cleanup(() => env.set('LLM_KIND', 'openai_compatible'))
    assert.isTrue(await llmAvailable('transcription'))
    assert.isFalse(await llmAvailable('speech'))
    const { text } = await transcribe(recording)
    assert.include(text, 'canned')
  })
})

test.group('Admin: models for sound', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Anthropic cannot be chosen, nor a chosen one become Anthropic', async ({
    client,
    assert,
  }) => {
    const admin = await createUser({ role: 'admin' })
    const claude = await connect('http://127.0.0.1:9', ['default'], { kind: 'anthropic' })
    const whisper = await connect('http://127.0.0.1:9/v1', [])
    const assign = (choices: Record<string, string>) =>
      client.put('/admin/llm/assignments').json(choices).withCsrfToken().loginAs(admin).redirects(0)

    for (const purpose of ['transcription', 'speech']) {
      await assign({ default: String(claude.id), [purpose]: String(claude.id) })
      assert.isNull(await LlmAssignment.findBy('purpose', purpose))
    }
    await assign({ default: String(claude.id), transcription: String(whisper.id) })
    const chosen = await LlmAssignment.findByOrFail('purpose', 'transcription')
    assert.equal(chosen.connectionId, whisper.id)

    const save = (fields: object) =>
      client
        .put(`/admin/llm/connections/${whisper.id}`)
        .json({
          name: 'Whisper',
          kind: 'openai_compatible',
          baseUrl: whisper.baseUrl,
          model: 'whisper/large',
          timeoutSeconds: 60,
          thinkingTokens: 0,
          enabled: true,
          ...fields,
        })
        .withCsrfToken()
        .loginAs(admin)
        .redirects(0)
    await save({ kind: 'anthropic' })
    await whisper.refresh()
    assert.equal(whisper.kind, 'openai_compatible')
    await save({ voice: ' nova ' })
    await whisper.refresh()
    assert.equal(whisper.voice, 'nova')
  })

  test('the model of the LLM_* variables is for chat', async ({ client, assert, cleanup }) => {
    env.set('LLM_MODEL', 'llama3.1:8b')
    cleanup(() => env.set('LLM_MODEL', ''))
    const admin = await createUser({ role: 'admin' })
    await client
      .put('/admin/llm/assignments')
      .json({ transcription: 'env' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    assert.lengthOf(await LlmAssignment.all(), 0)
  })

  test('a model for sound is tested with sound', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const server = await soundServer({ body: '{"text":""}' })
    const whisper = await connect(server.url, ['transcription'])
    const response = await client
      .post(`/admin/llm/connections/${whisper.id}/test`)
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    assert.include(JSON.stringify(response.flashMessages()), 'listened')
    assert.equal(server.seen[0].url, '/v1/audio/transcriptions')
    assert.include(server.seen[0].body, 'WAVEfmt')
  })
})
