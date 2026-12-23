import { test } from '@japa/runner'
import {
  VISITS_KEPT,
  VISIT_DAYS,
  addVisit,
  afterMove,
  answerProblem,
  dropVisit,
  formatReward,
  formatStay,
  looksLikeOnePerson,
  mailbox,
  readVisits,
  secondsToKeep,
  visitTo,
  type Visit,
} from '#domain/referrals'

const now = new Date('2026-06-01T12:00:00Z')
const seconds = now.getTime() / 1000
const DAY = 86_400

test.group('Referrals: the reward', () => {
  test('in words', ({ assert }) => {
    assert.equal(formatReward({ amount: 1500, currency: 'EUR' }), '€1,500')
    assert.equal(formatStay(1), '1 day')
    assert.equal(formatStay(90), '90 days')
  })

  test('only hiring counts', ({ assert }) => {
    assert.equal(afterMove('applied', 'offer', 'hired'), 'waiting')
    for (const to of ['reviewing', 'interview', 'offer', 'rejected', 'withdrawn']) {
      assert.isNull(afterMove('applied', 'new', to))
    }
  })

  test('taking back "hired" takes the reward back unless it is paid', ({ assert }) => {
    for (const status of ['waiting', 'due', 'not_due'] as const) {
      assert.equal(afterMove(status, 'hired', 'reviewing'), 'applied')
    }
    assert.isNull(afterMove('paid', 'hired', 'reviewing'))
    assert.isNull(afterMove('paid', 'offer', 'hired'))
    assert.isNull(afterMove('applied', 'hired', 'offer'))
  })

  test('"still there" needs the time to be over, "left" does not', ({ assert }) => {
    const early = { status: 'waiting', confirmFrom: new Date(now.getTime() + 1) } as const
    const over = { status: 'waiting', confirmFrom: now } as const
    assert.isNotNull(answerProblem(early, 'stayed', now))
    assert.isNull(answerProblem(early, 'left', now))
    assert.isNull(answerProblem(over, 'stayed', now))
    // A wrong click can be corrected, a paid reward cannot.
    assert.isNull(answerProblem({ ...over, status: 'due' }, 'left', now))
    assert.isNull(answerProblem({ ...over, status: 'not_due' }, 'stayed', now))
    assert.isNotNull(answerProblem({ ...over, status: 'paid' }, 'left', now))
    assert.isNotNull(answerProblem({ status: 'applied', confirmFrom: null }, 'left', now))
  })
})

test.group('Referrals: one person with two accounts', () => {
  test('an address with an addition is the same mailbox', ({ assert }) => {
    assert.equal(mailbox('Ana.Pop+jobs@Example.com'), 'ana.pop@example.com')
    assert.equal(mailbox('ana.pop+x@googlemail.com'), 'anapop@gmail.com')
    assert.notEqual(mailbox('ana.pop@example.com'), mailbox('anapop@example.com'))
  })

  test('the same phone, however it is written', ({ assert }) => {
    const a = (phone: string | null) => ({ email: 'a@example.com', phone })
    const b = (phone: string | null) => ({ email: 'b@example.com', phone })
    assert.isTrue(looksLikeOnePerson(a('+31 6 1234 5678'), b('06-12345678')))
    assert.isFalse(looksLikeOnePerson(a('+31 6 1234 5678'), b('+31 6 1234 5679')))
    assert.isFalse(looksLikeOnePerson(a(null), b(null)))
    assert.isFalse(looksLikeOnePerson(a('112'), b('112')))
    assert.isTrue(looksLikeOnePerson(a(null), { email: 'a+2@example.com', phone: null }))
  })
})

test.group('Referrals: opened links', () => {
  test('are forgotten after a while', ({ assert }) => {
    const old: Visit = { job: 1, code: 'a', at: seconds - VISIT_DAYS * DAY }
    const recent: Visit = { job: 2, code: 'b', at: seconds - VISIT_DAYS * DAY + 60 }
    const visits = readVisits([old, recent], now)
    assert.deepEqual(visits, [recent])
    assert.isNull(visitTo(visits, 1))
    assert.equal(secondsToKeep(visits, now), 60)
    assert.equal(secondsToKeep([], now), 0)
  })

  test('anything else in the cookie is nothing', ({ assert }) => {
    for (const value of [
      undefined,
      null,
      'x',
      {},
      [null, 1, { job: '1', code: 'a', at: seconds }],
    ]) {
      assert.deepEqual(readVisits(value, now), [])
    }
  })

  test('one per advert, and the last few adverts', ({ assert }) => {
    let visits = addVisit([], 1, 'a', now)
    visits = addVisit(visits, 1, 'b', now)
    assert.deepEqual(visits, [{ job: 1, code: 'b', at: seconds }])
    for (let job = 2; job <= VISITS_KEPT + 1; job++) visits = addVisit(visits, job, 'c', now)
    assert.lengthOf(visits, VISITS_KEPT)
    assert.isNull(visitTo(visits, 1))
    assert.isNull(visitTo(dropVisit(visits, 5), 5))
  })
})
