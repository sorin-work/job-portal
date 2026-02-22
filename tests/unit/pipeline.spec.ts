import { test } from '@japa/runner'
import { canMove, movesFrom, notifiesCandidate } from '#domain/pipeline'

test.group('pipeline moves', () => {
  test('open stages move freely, forwards and back', ({ assert }) => {
    assert.isTrue(canMove('new', 'interview'))
    assert.isTrue(canMove('interview', 'reviewing'))
    assert.isTrue(canMove('offer', 'rejected'))
  })

  test('hiring needs an offer and is final', ({ assert }) => {
    assert.isFalse(canMove('interview', 'hired'))
    assert.isTrue(canMove('offer', 'hired'))
    assert.deepEqual(movesFrom('hired'), [])
  })

  test('a rejection can only be taken back to reviewing', ({ assert }) => {
    assert.deepEqual(movesFrom('rejected'), ['reviewing'])
  })

  test('nobody moves a withdrawn application, and nobody withdraws for the candidate', ({
    assert,
  }) => {
    assert.deepEqual(movesFrom('withdrawn'), [])
    assert.isFalse(canMove('new', 'withdrawn'))
  })

  test('unknown stages are refused', ({ assert }) => {
    assert.isFalse(canMove('new', 'archived' as never))
  })
})

test.group('candidate emails', () => {
  test('sent for decisions and next steps', ({ assert }) => {
    assert.isTrue(notifiesCandidate('reviewing', 'interview'))
    assert.isTrue(notifiesCandidate('interview', 'offer'))
    assert.isTrue(notifiesCandidate('offer', 'hired'))
    assert.isTrue(notifiesCandidate('new', 'rejected'))
  })

  test('not for internal steps or steps back', ({ assert }) => {
    assert.isFalse(notifiesCandidate('new', 'reviewing'))
    assert.isFalse(notifiesCandidate('offer', 'interview'))
    assert.isFalse(notifiesCandidate('rejected', 'reviewing'))
  })
})
