import { test } from '@japa/runner'
import { askProblem, contactStatus, type EarlierRequest } from '#domain/contact_requests'

const now = new Date('2026-12-22T12:00:00Z')
const days = (count: number) => new Date(now.getTime() + count * 86_400_000)

test('a request that ran out has ended, whatever is stored', ({ assert }) => {
  assert.equal(contactStatus({ status: 'pending', expiresAt: days(1) }, now), 'pending')
  assert.equal(contactStatus({ status: 'pending', expiresAt: now }, now), 'ended')
  assert.equal(contactStatus({ status: 'accepted', expiresAt: days(-9) }, now), 'accepted')
})

test.group('askProblem', () => {
  const earlier = (overrides: Partial<EarlierRequest>): EarlierRequest => ({
    jobId: 1,
    status: 'pending',
    expiresAt: days(5),
    answeredAt: null,
    ...overrides,
  })

  test('once per advert, answered or not', ({ assert }) => {
    assert.isNull(askProblem([], 1, now))
    assert.match(askProblem([earlier({})], 1, now)!, /already/)
    assert.match(askProblem([earlier({ status: 'ended' })], 1, now)!, /already/)
    assert.isNull(askProblem([earlier({})], 2, now))
  })

  test('a no keeps the company quiet about every advert for a while', ({ assert }) => {
    const no = (ago: number) => earlier({ status: 'declined', answeredAt: days(-ago) })
    assert.match(askProblem([no(1)], 2, now)!, /not interested/)
    assert.match(askProblem([no(300), no(179)], null, now)!, /not interested/)
    assert.isNull(askProblem([no(181)], 2, now))
    assert.match(askProblem([no(181)], 1, now)!, /already/)
  })

  test('after a yes there is nothing left to ask for', ({ assert }) => {
    assert.match(askProblem([earlier({ status: 'accepted' })], 2, now)!, /contact details/)
  })
})
