import { test } from '@japa/runner'
import {
  CLAIM_SECONDS,
  HEARTBEAT_SECONDS,
  connectionLimit,
  describeError,
  isOwnMachine,
  pauseAfter,
} from '#domain/background_jobs'

test.group('Background jobs: rules', () => {
  test('pauses grow and end', ({ assert }) => {
    const mail = [1, 5, 30]
    assert.deepEqual(
      [1, 2, 3, 4].map((attempt) => pauseAfter(mail, attempt)),
      [1, 5, 30, null]
    )
    assert.isNull(pauseAfter([], 1))
  })

  test('a claim outlives what the features take for dead', ({ assert }) => {
    // 60 seconds of silence and a beat every 15, in the scorecard service.
    assert.isAbove(CLAIM_SECONDS - HEARTBEAT_SECONDS, 60)
  })

  test('a model on this machine or network: {$self}')
    .with([
      '',
      'http://localhost:11434/v1',
      'http://ollama:11434/v1',
      'http://host.docker.internal:11434/v1',
      'http://127.0.0.1:8080',
      'http://192.168.1.20:1234/v1',
      'http://172.20.0.4/v1',
      'http://10.0.0.8/v1',
      'http://[::1]:11434/v1',
      'http://gpu-box.local/v1',
    ])
    .run(({ assert }, url) => {
      assert.isTrue(isOwnMachine(url))
      assert.equal(connectionLimit(url), 1)
      assert.equal(connectionLimit(url, 2), 2)
    })

  test('a model of somebody else: {$self}')
    .with([
      'https://api.openai.com/v1',
      'https://api.anthropic.com',
      'http://172.32.0.1/v1',
      'https://10.example.com/v1',
    ])
    .run(({ assert }, url) => {
      assert.isFalse(isOwnMachine(url))
      assert.equal(connectionLimit(url), 3)
      assert.equal(connectionLimit(url, 0), 3)
    })

  test('errors are named without a word of what they say', ({ assert }) => {
    const smtp = Object.assign(new Error('550 <ana.pop@example.com> unknown'), {
      code: 'EENVELOPE',
      responseCode: 550,
      response: '550 <ana.pop@example.com> unknown',
    })
    const wrapped = Object.assign(new Error('Unable to send to ana.pop@example.com'), {
      code: 'E_MAIL_TRANSPORT_ERROR',
      cause: smtp,
    })
    assert.equal(describeError(wrapped), 'E_MAIL_TRANSPORT_ERROR EENVELOPE 550')
    assert.equal(describeError(new TypeError('Ana Pop is not a function')), 'TypeError')
    assert.equal(
      describeError(Object.assign(new Error('x'), { code: 'Ana Pop <ana@example.com>' })),
      'Error'
    )
    assert.equal(describeError('ana@example.com'), 'Error')
  })
})
