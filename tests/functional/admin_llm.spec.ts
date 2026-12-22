import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import env from '#start/env'
import AuditLog from '#models/audit_log'
import LlmAssignment from '#models/llm_assignment'
import LlmConnection from '#models/llm_connection'
import { decryptKey } from '#services/llm/connections'
import { LlmFailed } from '#services/llm/index'
import { createCompany, createUser, fakeLlm } from '#tests/helpers'

const KEY = 'sk-very-secret-key-4242'

const form = (overrides: Record<string, unknown> = {}) => ({
  name: 'Hosted',
  kind: 'openai_compatible',
  baseUrl: 'https://models.example.com/v1',
  model: 'some-model',
  apiKey: KEY,
  timeoutSeconds: 60,
  thinkingTokens: 4000,
  enabled: true,
  ...overrides,
})

test.group('Admin: AI models', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('admins only', async ({ client, assert }) => {
    const { owner } = await createCompany()
    for (const user of [owner, await createUser()]) {
      const page = await client.get('/admin/llm').loginAs(user)
      page.assertStatus(404)
      const post = await client
        .post('/admin/llm/connections')
        .json(form())
        .withCsrfToken()
        .loginAs(user)
      post.assertStatus(404)
      const probe = await client
        .post('/admin/llm/connections/env/test')
        .withCsrfToken()
        .loginAs(user)
      probe.assertStatus(404)
    }
    assert.lengthOf(await LlmConnection.all(), 0)
  })

  test('the first model does everything, and its key never reaches the page', async ({
    client,
    assert,
  }) => {
    const admin = await createUser({ role: 'admin' })
    await client.post('/admin/llm/connections').json(form()).withCsrfToken().loginAs(admin)

    const connection = await LlmConnection.firstOrFail()
    assert.notInclude(connection.apiKey!, KEY)
    assert.equal(decryptKey(connection), KEY)
    const assignment = await LlmAssignment.firstOrFail()
    assert.equal(assignment.purpose, 'default')
    assert.equal(assignment.connectionId, connection.id)

    const page = await client.get('/admin/llm').withInertia().loginAs(admin)
    page.assertInertiaPropsContains({
      connections: [{ name: 'Hosted', hasKey: true, keyHint: '4242' }],
      available: { default: true, interview: true },
    })
    const props = JSON.stringify(page.inertiaProps)
    assert.notInclude(props, KEY)
    assert.notInclude(props, connection.apiKey!)
    const entries = await AuditLog.all()
    const log = JSON.stringify(entries.map((entry) => entry.meta))
    assert.include(log, 'models.example.com')
    assert.notInclude(log, KEY)
  })

  test('a mistake in the form does not put the key into the session', async ({
    client,
    assert,
  }) => {
    const admin = await createUser({ role: 'admin' })
    const response = await client
      .post('/admin/llm/connections')
      .json(form({ baseUrl: 'file:///etc/passwd' }))
      .redirects(0)
      .withCsrfToken()
      .loginAs(admin)
    response.assertStatus(302)
    assert.notInclude(JSON.stringify(response.flashMessages()), KEY)
    assert.include(JSON.stringify(response.flashMessages()), 'http://')
    assert.lengthOf(await LlmConnection.all(), 0)
  })

  test('saving keeps the key, but not for another server', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    const save = (fields: Record<string, unknown>) =>
      client
        .put(`/admin/llm/connections/${connection.id}`)
        .json(form({ apiKey: '', ...fields }))
        .withCsrfToken()
        .loginAs(admin)
    await client.post('/admin/llm/connections').json(form()).withCsrfToken().loginAs(admin)
    const connection = await LlmConnection.firstOrFail()

    await save({ model: 'newer', baseUrl: 'https://models.example.com/v2' })
    await connection.refresh()
    assert.equal(connection.model, 'newer')
    assert.equal(decryptKey(connection), KEY)

    await save({ baseUrl: 'https://elsewhere.example.com/v1' })
    await connection.refresh()
    assert.equal(connection.baseUrl, 'https://models.example.com/v2')

    await save({ baseUrl: 'http://localhost:11434/v1', removeKey: true })
    await connection.refresh()
    assert.equal(connection.baseUrl, 'http://localhost:11434/v1')
    assert.isNull(connection.apiKey)
  })

  test('names are taken once', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    for (const name of ['Hosted', 'hosted']) {
      await client
        .post('/admin/llm/connections')
        .json(form({ name }))
        .withCsrfToken()
        .loginAs(admin)
    }
    assert.lengthOf(await LlmConnection.all(), 1)
  })

  test('purposes are assigned, and a model in use stays', async ({ client, assert }) => {
    const admin = await createUser({ role: 'admin' })
    for (const name of ['Hosted', 'Local']) {
      await client
        .post('/admin/llm/connections')
        .json(form({ name }))
        .withCsrfToken()
        .loginAs(admin)
    }
    const hosted = await LlmConnection.findByOrFail('name', 'Hosted')
    const local = await LlmConnection.findByOrFail('name', 'Local')
    const assign = (choices: Record<string, string>) =>
      client.put('/admin/llm/assignments').json(choices).withCsrfToken().loginAs(admin)
    const remove = (id: number) =>
      client.delete(`/admin/llm/connections/${id}`).withCsrfToken().loginAs(admin)

    await assign({ default: String(hosted.id), cv_import: String(local.id), interview: '' })
    const rows = await LlmAssignment.query().orderBy('purpose')
    assert.deepEqual(
      rows.map((row) => [row.purpose, row.connectionId]),
      [
        ['cv_import', local.id],
        ['default', hosted.id],
      ]
    )

    await remove(local.id)
    assert.isNotNull(await LlmConnection.find(local.id))
    // Neither an unknown model nor an environment that is not set.
    await assign({ default: '999999' })
    await assign({ default: 'env' })
    assert.lengthOf(await LlmAssignment.all(), 2)

    await assign({ default: String(hosted.id) })
    await remove(local.id)
    assert.isNull(await LlmConnection.find(local.id))
  })

  test('saying hello shows the answer, or what the server said cut short', async ({
    client,
    assert,
  }) => {
    const admin = await createUser({ role: 'admin' })
    await client.post('/admin/llm/connections').json(form()).withCsrfToken().loginAs(admin)
    const connection = await LlmConnection.firstOrFail()
    const sayHello = () =>
      client
        .post(`/admin/llm/connections/${connection.id}/test`)
        .redirects(0)
        .withCsrfToken()
        .loginAs(admin)

    fakeLlm().answer(
      'default',
      'Hello!',
      new LlmFailed('setup', { detail: `HTTP 401: ${'nope '.repeat(100)}` })
    )
    const good = await sayHello()
    assert.match(String(good.flashMessage('success')), /answered in .* Hello!$/)
    const bad = await sayHello()
    const failed = String(bad.flashMessage('error'))
    assert.include(failed, 'HTTP 401: nope')
    assert.isBelow(failed.length, 260)
  })

  test('the connection from the environment is shown read only, without its key', async ({
    client,
    assert,
    cleanup,
  }) => {
    env.set('LLM_MODEL', 'env-model')
    env.set('LLM_API_KEY', KEY)
    cleanup(() => {
      env.set('LLM_MODEL', '')
      env.set('LLM_API_KEY', '')
    })
    const admin = await createUser({ role: 'admin' })
    const page = await client.get('/admin/llm').withInertia().loginAs(admin)
    page.assertInertiaPropsContains({
      environment: { model: 'env-model', baseUrl: 'https://api.openai.com/v1', keyHint: '4242' },
      available: { default: true },
    })
    assert.notInclude(JSON.stringify(page.inertiaProps), KEY)
  })
})
