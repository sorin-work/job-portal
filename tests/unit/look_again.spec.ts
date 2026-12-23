import { test } from '@japa/runner'
import {
  ANSWER_WITHIN_DAYS,
  ASK_WITHIN_DAYS,
  REMIND_DAYS_BEFORE,
  answerDue,
  askUntil,
  changedTopics,
  isShown,
  judgedTopic,
  lookAgainState,
  reminderFor,
} from '#domain/look_again'
import { SCORES, SCORE_MEANINGS, TOPIC_GAPS, type TopicGap } from '#domain/scorecard'

const DAY = 24 * 60 * 60 * 1000
const day = (n: number) => new Date(Date.UTC(2027, 0, 1) + n * DAY)
const statuses = [
  'new',
  'reviewing',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
] as const

test.group('Looking again: when the candidate may read', () => {
  test('only when it was shown or when the application is over', ({ assert }) => {
    assert.deepEqual(
      statuses.filter((status) => isShown({ status, released: false })),
      ['hired', 'rejected', 'withdrawn']
    )
    for (const status of statuses) assert.isTrue(isShown({ status, released: true }))
  })

  test('the time to ask starts with the later of the two', ({ assert }) => {
    const until = (n: number) => day(n + ASK_WITHIN_DAYS)
    const shown = { status: 'interview', releasedAt: day(1), endedAt: null } as const
    assert.deepEqual(askUntil(shown), until(1))
    assert.deepEqual(askUntil({ ...shown, status: 'rejected', endedAt: day(9) }), until(9))
    assert.deepEqual(askUntil({ status: 'hired', releasedAt: null, endedAt: day(3) }), until(3))
    // A rejection that was taken back does not count any more.
    assert.isNull(askUntil({ status: 'reviewing', releasedAt: null, endedAt: day(3) }))
    assert.isNull(askUntil({ status: 'withdrawn', releasedAt: day(1), endedAt: day(3) }))
  })
})

test.group('Looking again: the request', () => {
  test('open, late, answered, ended', ({ assert }) => {
    const facts = { status: 'rejected' as const, dueAt: answerDue(day(0)), answeredAt: null }
    assert.equal(lookAgainState(facts, day(ANSWER_WITHIN_DAYS - 1)), 'open')
    assert.equal(lookAgainState(facts, day(ANSWER_WITHIN_DAYS)), 'late')
    assert.equal(lookAgainState({ ...facts, answeredAt: day(20) }, day(21)), 'answered')
    const withdrawn = { ...facts, status: 'withdrawn' as const }
    assert.equal(lookAgainState(withdrawn, day(20)), 'ended')
    assert.equal(lookAgainState({ ...withdrawn, answeredAt: day(2) }, day(20)), 'answered')
  })

  test('one reminder before the day and one after it', ({ assert }) => {
    const fresh = { dueAt: day(14), remindedAt: null, lateToldAt: null }
    const soon = 14 - REMIND_DAYS_BEFORE
    assert.isNull(reminderFor(fresh, day(soon - 1)))
    assert.equal(reminderFor(fresh, day(soon)), 'soon')
    const reminded = { ...fresh, remindedAt: day(soon) }
    assert.isNull(reminderFor(reminded, day(13)))
    assert.equal(reminderFor(reminded, day(14)), 'late')
    // The scheduler was off for a while: one email, not two.
    assert.equal(reminderFor(fresh, day(15)), 'late')
    assert.isNull(reminderFor({ ...reminded, lateToldAt: day(15) }, day(40)))
  })

  test('what is judged differently now', ({ assert }) => {
    assert.deepEqual(changedTopics([4, null, 3], [4, null, 3]), [])
    assert.deepEqual(changedTopics([4, null, 3], [4, 2, null]), [1, 2])
  })
})

test.group('Looking again: a topic as the candidate reads it', () => {
  const topic = {
    title: 'Reviewing code',
    score: 3 as const,
    gap: null,
    reason: 'SECRET 3 of 5 because',
    quotes: ['I say which is which'],
  }

  test('words and quotes, no number and no reason', ({ assert }) => {
    const judged = judgedTopic(topic, null)
    assert.deepEqual(judged, {
      title: 'Reviewing code',
      words: SCORE_MEANINGS[3],
      note: null,
      person: null,
      quotes: ['I say which is which'],
    })
    for (const score of SCORES) {
      assert.notMatch(JSON.stringify(judgedTopic({ ...topic, score }, null)), /\d|SECRET/)
    }
  })

  test('the score of a person counts, and a confirmed one is not called changed', ({ assert }) => {
    assert.deepInclude(judgedTopic(topic, { score: 5 }), {
      words: SCORE_MEANINGS[5],
      person: 'changed',
    })
    assert.equal(judgedTopic(topic, { score: 3 }).person, 'confirmed')
    assert.deepInclude(judgedTopic(topic, { score: null }), {
      words: 'Not enough to say',
      person: 'changed',
    })
  })

  test('a gap is explained until a person has filled it', ({ assert }) => {
    for (const gap of Object.keys(TOPIC_GAPS) as TopicGap[]) {
      const none = { ...topic, score: null, gap, quotes: [] }
      assert.isString(judgedTopic(none, null).note)
      assert.isNull(judgedTopic(none, { score: 4 }).note)
    }
  })
})
