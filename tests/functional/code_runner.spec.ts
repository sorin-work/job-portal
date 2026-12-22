import { test } from '@japa/runner'
import type { TestContext } from '@japa/runner/core'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type RequestListener } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import FakeRunner from '#services/code_runner/fake'
import { runnerFromConfig } from '#services/code_runner/registry'
import { RunnerUnavailable } from '#services/code_runner/runner'
import SandboxRunner from '#services/code_runner/sandbox'

const job = { language: 'python' as const, code: 'print(1)', inputs: ['a', 'b'], timeoutMs: 1000 }

/** A stand-in for docker/code-runner on a socket of its own. */
async function standIn(cleanup: TestContext['cleanup'], listener: RequestListener) {
  const folder = await mkdtemp(join(tmpdir(), 'runner-'))
  const socket = join(folder, 'runner.sock')
  const server = createServer(listener)
  await new Promise<void>((resolve) => server.listen(socket, resolve))
  cleanup(async () => {
    server.closeAllConnections()
    server.close()
    await rm(folder, { recursive: true, force: true })
  })
  return new SandboxRunner({ socket })
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error as RunnerUnavailable
  }
  throw new Error('this should have failed')
}

test.group('Code runner: the adapter', () => {
  test('sends the job and gives the outcomes back', async ({ assert, cleanup }) => {
    let received = ''
    const runner = await standIn(cleanup, async (request, response) => {
      if (request.url === '/health') return response.end('{"languages":["python"]}')
      for await (const chunk of request) received += chunk
      const result = { status: 'ok', stdout: 'ü\n', stderr: '', ms: 3, exitCode: 0 }
      response.end(JSON.stringify({ results: [result, { ...result, status: 'timeout' }] }))
    })
    assert.isTrue(await runner.ready())
    assert.deepEqual(await runner.run(job), [
      { status: 'ok', stdout: 'ü\n', stderr: '', ms: 3 },
      { status: 'timeout', stdout: 'ü\n', stderr: '', ms: 3 },
    ])
    assert.deepEqual(JSON.parse(received), job)
  })

  test('a runner that is not there was not reached', async ({ assert }) => {
    const runner = new SandboxRunner({ socket: '/nonexistent/runner.sock' })
    assert.isFalse(await runner.ready())
    const error = await failure(runner.run(job))
    assert.instanceOf(error, RunnerUnavailable)
    assert.isFalse(error.reached)
  })

  test('busy does not count as reached, falling over does', async ({ assert, cleanup }) => {
    const busy = await standIn(cleanup, (_, response) => response.writeHead(503).end('{}'))
    assert.isFalse(((await failure(busy.run(job))) as RunnerUnavailable).reached)
    const dying = await standIn(cleanup, (request) => request.socket.destroy())
    const error = await failure(dying.run(job))
    assert.instanceOf(error, RunnerUnavailable)
    assert.isTrue(error.reached)
  })

  test('nonsense for an answer is a failure, not a result', async ({ assert, cleanup }) => {
    const fine = { status: 'ok', stdout: '', stderr: '', ms: 1 }
    for (const body of [
      'not json',
      'null',
      '{}',
      JSON.stringify({ results: [fine] }),
      JSON.stringify({ results: [fine, { ...fine, status: 'passed' }] }),
      JSON.stringify({ results: [fine, { ...fine, stdout: 7 }] }),
      JSON.stringify({ results: [fine, null] }),
    ]) {
      const runner = await standIn(cleanup, (_, response) => response.end(body))
      assert.instanceOf(await failure(runner.run(job)), RunnerUnavailable, body)
    }
  })
})

test.group('Code runner: the configuration', () => {
  test('none, unknown and fake in production', ({ assert }) => {
    assert.isNull(runnerFromConfig({ name: undefined, inProduction: true }))
    assert.isNull(runnerFromConfig({ name: '', inProduction: true }))
    assert.equal(runnerFromConfig({ name: 'sandbox', inProduction: true })!.name, 'sandbox')
    assert.instanceOf(runnerFromConfig({ name: 'fake', inProduction: false }), FakeRunner)
    assert.throws(() => runnerFromConfig({ name: 'fake', inProduction: true }), /production/)
    assert.throws(() => runnerFromConfig({ name: 'constructor', inProduction: false }), /known are/)
  })

  test('the fake one does what the comment says', async ({ assert }) => {
    const fake = new FakeRunner()
    const run = async (code: string) => {
      const [, second] = await fake.run({ ...job, code })
      return second
    }
    assert.deepInclude(await run('anything'), { status: 'ok', stdout: 'b' })
    assert.deepInclude(await run('// fake:print 355'), { status: 'ok', stdout: '355\n' })
    assert.deepInclude(await run('# fake:timeout'), { status: 'timeout' })
    assert.instanceOf(await failure(run('# fake:down')), RunnerUnavailable)
  })
})
