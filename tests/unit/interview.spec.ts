import { test } from '@japa/runner'
import {
  FOLLOW_UPS_PER_TOPIC,
  GRACE_SECONDS,
  INTERVIEW_QUESTION_MAX,
  canInviteAgain,
  cleanQuestion,
  clockText,
  guideProblem,
  interviewBlock,
  overdue,
  planTurn,
  resolveTurn,
  secondsLeft,
  type AskedQuestion,
} from '#domain/interview'

const topic = (number: number, followUp = false): AskedQuestion => ({ topic: number, followUp })
const plan = (asked: AskedQuestion[], rest: Partial<Parameters<typeof planTurn>[0]> = {}) =>
  planTurn({ topics: 3, maxQuestions: 12, secondsLeft: 600, asked, ...rest })

/** An interview with a model that always gives the same verdict. */
function play(options: { topics: number; maxQuestions: number; vague: boolean }) {
  const asked: AskedQuestion[] = []
  for (let guard = 0; guard < 200; guard++) {
    const step = planTurn({ ...options, asked, secondsLeft: 600 })
    if (step.kind === 'end') return { asked, reason: step.reason }
    if (step.kind === 'ask') {
      asked.push(topic(step.topic))
      continue
    }
    const result = resolveTurn(step, { vague: options.vague, followUp: 'More?', next: 'Next?' })
    if (result.kind === 'end') return { asked, reason: 'complete' }
    asked.push({ topic: result.topic, followUp: result.followUp })
  }
  throw new Error('the interview never ends')
}

test.group('Interview: the next step', () => {
  test('starts with the first topic, whatever the clock says', ({ assert }) => {
    assert.deepEqual(plan([]), { kind: 'ask', topic: 0 })
  })

  test('after an answer the model may judge it, and code knows what follows', ({ assert }) => {
    assert.deepEqual(plan([topic(0)]), { kind: 'judge', topic: 0, next: 1 })
    assert.deepEqual(plan([topic(0), topic(1), topic(2)]), { kind: 'judge', topic: 2, next: null })
  })

  test('no third follow-up on one topic', ({ assert }) => {
    const asked = [topic(0), ...Array.from({ length: FOLLOW_UPS_PER_TOPIC }, () => topic(0, true))]
    assert.deepEqual(plan(asked), { kind: 'ask', topic: 1 })
  })

  test('follow-ups stop when the questions are needed for the other topics', ({ assert }) => {
    assert.deepEqual(plan([topic(0)], { maxQuestions: 3 }), { kind: 'ask', topic: 1 })
    assert.deepEqual(plan([topic(0)], { maxQuestions: 4 }), { kind: 'judge', topic: 0, next: 1 })
  })

  test('ends when the questions are used up, or the time is', ({ assert }) => {
    assert.deepEqual(plan([topic(0), topic(1), topic(2)], { maxQuestions: 3 }), {
      kind: 'end',
      reason: 'complete',
    })
    assert.deepEqual(plan([topic(0)], { secondsLeft: 10 }), { kind: 'end', reason: 'time' })
  })

  test('without judgement it goes through the topics once', ({ assert }) => {
    assert.deepEqual(plan([topic(0)], { followUps: false }), { kind: 'ask', topic: 1 })
    assert.deepEqual(plan([topic(0), topic(1), topic(2)], { followUps: false }), {
      kind: 'end',
      reason: 'complete',
    })
  })

  test(
    'a model that finds everything vague still reaches every topic and the end ({topics} topics, {maxQuestions} questions)'
  )
    .with([
      { topics: 3, maxQuestions: 3 },
      { topics: 3, maxQuestions: 12 },
      { topics: 8, maxQuestions: 10 },
      { topics: 8, maxQuestions: 25 },
    ])
    .run(({ assert }, { topics, maxQuestions }) => {
      const { asked, reason } = play({ topics, maxQuestions, vague: true })
      assert.equal(reason, 'complete')
      assert.isAtMost(asked.length, maxQuestions)
      assert.equal(new Set(asked.map((q) => q.topic)).size, topics)
      const order = asked.map((q) => q.topic)
      assert.deepEqual(
        order,
        [...order].sort((a, b) => a - b)
      )
    })

  test('a model that is always content asks one question per topic', ({ assert }) => {
    assert.deepEqual(play({ topics: 4, maxQuestions: 12, vague: false }).asked, [
      topic(0),
      topic(1),
      topic(2),
      topic(3),
    ])
  })
})

test.group('Interview: the verdict of the model', () => {
  const judge = { kind: 'judge', topic: 0, next: 1 } as const
  const last = { kind: 'judge', topic: 2, next: null } as const

  test('vague with a question is a follow-up', ({ assert }) => {
    assert.deepEqual(resolveTurn(judge, { vague: true, followUp: 'How?', next: 'B?' }), {
      kind: 'question',
      topic: 0,
      followUp: true,
      text: 'How?',
    })
  })

  test('vague without a question goes on', ({ assert }) => {
    assert.deepInclude(resolveTurn(judge, { vague: true, followUp: '  ', next: 'B?' }), {
      topic: 1,
      text: 'B?',
    })
  })

  test('no usable verdict means the next topic, and at the last topic the end', ({ assert }) => {
    assert.deepEqual(resolveTurn(judge, null), {
      kind: 'question',
      topic: 1,
      followUp: false,
      text: null,
    })
    assert.deepEqual(resolveTurn(last, null), { kind: 'end' })
  })

  test('a model cannot go on after the last topic', ({ assert }) => {
    assert.deepEqual(resolveTurn(last, { vague: false, next: 'One more thing?' }), { kind: 'end' })
  })
})

test.group('Interview: the clock', () => {
  const now = new Date('2026-05-01T10:00:00Z')
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000)
  const later = new Date('2026-05-02T10:00:00Z')

  test('runs only while a question is open', ({ assert }) => {
    const clock = { minutes: 10, secondsUsed: 100 }
    assert.equal(secondsLeft({ ...clock, questionOpenedAt: null }, now), 500)
    assert.equal(secondsLeft({ ...clock, questionOpenedAt: ago(60) }, now), 440)
    assert.equal(secondsLeft({ ...clock, questionOpenedAt: ago(-5) }, now), 500)
  })

  test('is over after the grace period, since the moment the time was up', ({ assert }) => {
    const running = { minutes: 10, secondsUsed: 0, expiresAt: later }
    const opened = ago(600 + GRACE_SECONDS)
    assert.isNull(overdue({ ...running, questionOpenedAt: opened }, now))
    assert.deepEqual(overdue({ ...running, questionOpenedAt: ago(601 + GRACE_SECONDS) }, now), {
      reason: 'time',
      at: ago(1 + GRACE_SECONDS),
    })
  })

  test('without an open question it waits until it expires', ({ assert }) => {
    const waiting = { minutes: 10, secondsUsed: 0, questionOpenedAt: null }
    assert.isNull(overdue({ ...waiting, expiresAt: later }, now))
    assert.deepEqual(overdue({ ...waiting, expiresAt: ago(5) }, now), {
      reason: 'abandoned',
      at: ago(5),
    })
  })

  test('as text', ({ assert }) => {
    assert.equal(clockText(1445), '24:05')
    assert.equal(clockText(3729), '1:02:09')
    assert.equal(clockText(-3), '0:00')
  })
})

test.group('Interview: who may go on', () => {
  const fine = {
    started: false,
    applicationActive: true,
    onHold: false,
    guideEnabled: true,
    modelAvailable: true,
  }

  test('the reasons, the most final first', ({ assert }) => {
    assert.isNull(interviewBlock(fine))
    assert.equal(interviewBlock({ ...fine, applicationActive: false, onHold: true }), 'closed')
    assert.equal(interviewBlock({ ...fine, onHold: true }), 'hold')
    assert.equal(interviewBlock({ ...fine, guideEnabled: false }), 'off')
    assert.equal(interviewBlock({ ...fine, modelAvailable: false }), 'unavailable')
  })

  test('a running interview does not depend on the guide any more', ({ assert }) => {
    const running = { ...fine, started: true, guideEnabled: false }
    assert.isNull(interviewBlock(running))
    assert.equal(interviewBlock({ ...running, onHold: true }), 'hold')
  })

  test('inviting again', ({ assert }) => {
    const now = new Date('2026-05-01T10:00:00Z')
    const past = new Date('2026-04-01T10:00:00Z')
    const later = new Date('2026-06-01T10:00:00Z')
    const again = (
      status: Parameters<typeof canInviteAgain>[0]['status'],
      endReason: Parameters<typeof canInviteAgain>[0]['endReason'],
      expiresAt = past
    ) => canInviteAgain({ status, endReason, expiresAt }, now)
    assert.isTrue(again('invited', null))
    assert.isFalse(again('invited', null, later))
    assert.isTrue(again('finished', 'time'))
    assert.isTrue(again('finished', 'technical'))
    assert.isFalse(again('finished', 'complete'))
    assert.isFalse(again('active', null))
    assert.isFalse(again('person', null))
  })
})

test.group('Interview: small things', () => {
  test('a question without its wrapping: {given}')
    .with([
      { given: '"What did you build?"', clean: 'What did you build?' },
      { given: 'Question: What did you build?', clean: 'What did you build?' },
      { given: '**Next question:** What did you build?', clean: 'What did you build?' },
      { given: 'What does "done" mean to you?', clean: 'What does "done" mean to you?' },
      { given: '  \n', clean: '' },
      { given: '...', clean: '' },
      { given: 'Welche API?', clean: 'Welche API?' },
    ])
    .run(({ assert }, { given, clean }) => assert.equal(cleanQuestion(given), clean))

  test('a question that goes on for pages is cut', ({ assert }) => {
    assert.lengthOf(cleanQuestion('a'.repeat(5000)), INTERVIEW_QUESTION_MAX)
  })

  test('a guide needs a question per topic', ({ assert }) => {
    assert.isNull(guideProblem({ topics: [1, 2, 3], maxQuestions: 3 }))
    assert.isString(guideProblem({ topics: [1, 2, 3, 4], maxQuestions: 3 }))
  })
})
