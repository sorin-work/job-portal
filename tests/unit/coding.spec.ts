import { test } from '@japa/runner'
import {
  OUTPUT_KEPT,
  canSendAgain,
  cleanText,
  judge,
  sameOutput,
  type Outcome,
} from '#domain/coding'

const outcome = (overrides: Partial<Outcome> = {}): Outcome => ({
  status: 'ok',
  stdout: '',
  stderr: '',
  ms: 5,
  ...overrides,
})

test.group('Coding: comparing outputs', () => {
  test('white space at the ends does not matter, everything else does', ({ assert }) => {
    assert.isTrue(sameOutput('1\n2', '1\n2\n'))
    assert.isTrue(sameOutput('1\r\n2', '1  \n2\n\n'))
    assert.isTrue(sameOutput('', '\n'))
    assert.isFalse(sameOutput('1\n2', '1\n\n2'))
    assert.isFalse(sameOutput('  1', '1'))
    assert.isFalse(sameOutput('a', 'A'))
  })

  test('only a program that ended well can pass', ({ assert }) => {
    const item = { name: null, input: '1', expected: '2' }
    assert.equal(judge(item, outcome({ stdout: '2\n' })).status, 'passed')
    assert.equal(judge(item, outcome({ stdout: '3\n' })).status, 'wrong')
    for (const status of ['error', 'timeout', 'memory', 'output', 'skipped'] as const) {
      assert.equal(judge(item, outcome({ status, stdout: '2\n' })).status, status)
    }
  })

  test('a long right answer is compared before it is cut', ({ assert }) => {
    const long = 'x'.repeat(OUTPUT_KEPT * 2)
    const result = judge({ name: null, input: '', expected: long }, outcome({ stdout: long }))
    assert.equal(result.status, 'passed')
    assert.lengthOf(result.output, OUTPUT_KEPT)
    const wrong = judge({ name: null, input: '', expected: long }, outcome({ stdout: `${long}y` }))
    assert.equal(wrong.status, 'wrong')
  })

  test('text is made fit for the database and the page', ({ assert }) => {
    assert.equal(cleanText('a\u0000b\u001b[31mred\u001b[0m\r\nc\td\u0007', 100), 'abred\nc\td')
    assert.equal(cleanText('<script>', 100), '<script>')
    // Cut through the middle of an emoji: no half of it stays.
    assert.isTrue(cleanText('ab😀cd', 4).isWellFormed())
    assert.isTrue(cleanText('\ud800', 10).isWellFormed())
    assert.lengthOf(cleanText('abcdef', 4), 4)
  })
})

test.group('Coding: sending it again', () => {
  const now = new Date('2026-12-22T12:00:00Z')
  const later = new Date('2026-12-23T12:00:00Z')
  const earlier = new Date('2026-12-21T12:00:00Z')

  test('after an invitation or the time ran out, not after a hand-in', ({ assert }) => {
    const attempt = { status: 'invited', endReason: null, expiresAt: later } as const
    assert.isFalse(canSendAgain(attempt, now))
    assert.isTrue(canSendAgain({ ...attempt, expiresAt: earlier }, now))
    const over = { status: 'finished', expiresAt: later } as const
    assert.isTrue(canSendAgain({ ...over, endReason: 'time' }, now))
    assert.isTrue(canSendAgain({ ...over, endReason: 'abandoned' }, now))
    assert.isFalse(canSendAgain({ ...over, endReason: 'handed_in' }, now))
    assert.isFalse(canSendAgain({ ...attempt, status: 'active' }, now))
    assert.isFalse(canSendAgain({ ...attempt, status: 'declined' }, now))
  })
})
