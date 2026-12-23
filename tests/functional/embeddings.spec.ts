import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import LlmAssignment from '#models/llm_assignment'
import LlmConnection from '#models/llm_connection'
import { connectionFor, toTarget } from '#services/llm/connections'
import { embedTexts } from '#services/llm/embeddings'
import type { LlmFailed } from '#services/llm/index'
import { connectEmbeddings, embeddingServer } from '#tests/embedding_server'
import { createUser } from '#tests/helpers'

const failure = async (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error) => error as LlmFailed
  )

test.group('Embeddings over HTTP', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('the model and the texts are sent, and nothing else', async ({ assert }) => {
    const server = await embeddingServer()
    // Some servers answer in any order.
    server.answer = () => ({
      data: [
        { index: 1, embedding: [0, 5] },
        { index: 0, embedding: [3, 4] },
      ],
      usage: { prompt_tokens: 7 },
    })
    const connection = await connectEmbeddings(server)
    const vectors = await embedTexts(toTarget(connection), ['one', 'two'])

    assert.deepEqual(vectors, [
      [0.6, 0.8],
      [0, 1],
    ])
    assert.lengthOf(server.seen, 1)
    assert.equal(server.seen[0].url, '/v1/embeddings')
    assert.equal(server.seen[0].authorization, 'Bearer sk-test-0123456789')
    assert.deepEqual(server.seen[0].body, { model: 'embed-small', input: ['one', 'two'] })

    const call = await db.from('llm_calls').orderBy('id', 'desc').first()
    assert.containsSubset(call, {
      purpose: 'embedding',
      input_tokens: 7,
      output_tokens: 0,
      outcome: 'answered',
    })
  })

  test('answers that would mix up texts are refused: {name}')
    .with([
      { name: 'a chat model', body: { choices: [{ message: { content: 'Hello' } }] } },
      { name: 'one too few', body: { data: [{ index: 0, embedding: [1] }] } },
      {
        name: 'the same one twice',
        body: {
          data: [
            { index: 0, embedding: [1] },
            { index: 0, embedding: [2] },
          ],
        },
      },
      { name: 'two lengths', body: { data: [{ embedding: [1] }, { embedding: [1, 2] }] } },
      { name: 'only zeros', body: { data: [{ embedding: [1, 1] }, { embedding: [0, 0] }] } },
      { name: 'not numbers', body: { data: [{ embedding: [1] }, { embedding: ['1'] }] } },
      { name: 'empty', body: { data: [{ embedding: [] }, { embedding: [] }] } },
      {
        name: 'too long to compare',
        body: { data: Array.from({ length: 2 }, () => ({ embedding: Array(16_001).fill(1) })) },
      },
    ])
    .run(async ({ assert }, { body }) => {
      const server = await embeddingServer()
      server.answer = () => body
      const connection = await connectEmbeddings(server)
      const error = await failure(embedTexts(toTarget(connection), ['one', 'two']))
      assert.equal(error?.reason, 'setup')
      assert.lengthOf(server.seen, 1)
    })

  test('only the model that was chosen for it is asked', async ({ assert }) => {
    const server = await embeddingServer()
    const connection = await connectEmbeddings(server)
    await LlmAssignment.query().delete()
    await LlmAssignment.create({ purpose: 'default', connectionId: connection.id })
    assert.isNull(await connectionFor('embedding'))

    await LlmAssignment.create({ purpose: 'embedding', connectionId: connection.id })
    const chosen = await connectionFor('embedding')
    assert.equal(chosen?.id, connection.id)
    await connection.merge({ enabled: false }).save()
    assert.isNull(await connectionFor('embedding'))
  })

  test('a model set up in LLM_* variables is for chat, except the canned answers', async ({
    assert,
    cleanup,
  }) => {
    cleanup(() => {
      env.set('LLM_KIND', 'openai_compatible')
      env.set('LLM_MODEL', '')
    })
    env.set('LLM_MODEL', 'gpt-something')
    env.set('LLM_BASE_URL', 'http://127.0.0.1:9/v1')
    assert.isNull(await connectionFor('embedding'))
    env.set('LLM_KIND', 'fake')
    const canned = await connectionFor('embedding')
    assert.equal(canned?.kind, 'fake')
  })

  test('a connection for Anthropic cannot be chosen', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const connection = await LlmConnection.create({
      name: 'Claude',
      kind: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      model: 'claude',
      apiKey: null,
      timeoutSeconds: 5,
      thinkingTokens: 0,
      enabled: true,
    })
    const response = await client
      .put('/admin/llm/assignments')
      .json({ embedding: String(connection.id) })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    assert.match(String(response.flashMessage('errorsBag').embedding), /cannot do this/)
    assert.isNull(await connectionFor('embedding'))
  })

  test('"Say hello" asks for a vector', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const server = await embeddingServer()
    const connection = await connectEmbeddings(server)
    const response = await client
      .post(`/admin/llm/connections/${connection.id}/test`)
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    assert.match(String(response.flashMessage('success')), /vector of 64 numbers/)
    assert.equal(server.seen[0].url, '/v1/embeddings')
  })
})
