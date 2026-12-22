import { test } from '@japa/runner'
import {
  addDays,
  countRight,
  drawQuestions,
  drawnQuestion,
  endOfAttempt,
  neededRight,
  nextStart,
  questionProblem,
  validUntil,
  wasExcusedRecently,
  withAnswers,
  type DrawnQuestion,
} from '#domain/skill_tests'
import { parseQuestionFile } from '#domain/skill_test_file'

const NOW = new Date('2026-06-15T12:00:00Z')
const bankOf = (size: number) => Array.from({ length: size }, (_, index) => ({ id: index + 1 }))
const ids = (questions: Array<{ id: number }>) => questions.map((question) => question.id)

/** The same row of numbers every time, so a failure can be repeated. */
function seeded(seed = 1) {
  let state = seed
  return () => {
    state = (state * 48_271) % 2_147_483_647
    return state / 2_147_483_647
  }
}

test.group('Skill tests: drawing', () => {
  test('draws the asked number without repeats, and not always the same', ({ assert }) => {
    const random = seeded()
    const draws = Array.from({ length: 20 }, () =>
      ids(drawQuestions(bankOf(12), [], 6, random)).sort((a, b) => a - b)
    )
    for (const draw of draws) assert.lengthOf(new Set(draw), 6)
    assert.isAbove(new Set(draws.map(String)).size, 1)
  })

  test('a second try has other questions when there are enough', ({ assert }) => {
    const random = seeded(7)
    for (let i = 0; i < 20; i++) {
      const first = ids(drawQuestions(bankOf(12), [], 6, random))
      const second = ids(drawQuestions(bankOf(12), [first], 6, random))
      assert.isEmpty(second.filter((id) => first.includes(id)))
    }
  })

  test('a small bank is filled up with those from longest ago', ({ assert }) => {
    const random = seeded(3)
    for (let i = 0; i < 20; i++) {
      // 8 is new, 1 and 2 were in the first try only, the rest came last.
      const drawn = ids(
        drawQuestions(
          bankOf(8),
          [
            [3, 4, 5, 6, 7],
            [1, 2, 3],
          ],
          4,
          random
        )
      )
      assert.includeMembers(drawn, [8, 1, 2])
      assert.lengthOf(new Set(drawn), 4)
    }
  })

  test('the answers get another order, and the right ones move along', ({ assert }) => {
    const options = ['a', 'b', 'c', 'd'].map((text) => ({ text, right: text < 'c' }))
    const orders = new Set<string>()
    const random = seeded(5)
    for (let i = 0; i < 20; i++) {
      const drawn = drawnQuestion({ id: 1, prompt: 'Which?', options }, random)
      orders.add(drawn.options.join(''))
      assert.sameMembers(
        drawn.right.map((index) => drawn.options[index]),
        ['a', 'b']
      )
    }
    assert.isAbove(orders.size, 1)
  })
})

const one: DrawnQuestion = { id: 1, prompt: 'One?', options: ['a', 'b', 'c'], right: [1] }
const two: DrawnQuestion = { id: 2, prompt: 'Two?', options: ['a', 'b', 'c'], right: [0, 2] }

test.group('Skill tests: counting', () => {
  test('exactly the right answers count, nothing in between', ({ assert }) => {
    assert.equal(countRight([one, two], [[1], [0, 2]]), 2)
    assert.equal(countRight([one, two], [[0], [0]]), 0)
    assert.equal(countRight([one, two], [null, [0, 1, 2]]), 0)
    assert.equal(countRight([one, two], []), 0)
  })

  test('how many are needed is rounded up', ({ assert }) => {
    assert.equal(neededRight(10, 70), 7)
    assert.equal(neededRight(6, 70), 5)
    assert.equal(neededRight(40, 100), 40)
  })

  test('what does not fit the questions is refused', ({ assert }) => {
    const send = (question: number, choices: number[]) =>
      withAnswers([one, two], [null, [1]], [{ question, choices }])
    assert.deepEqual(send(0, [2]), [[2], [1]])
    assert.deepEqual(send(1, [2, 0, 2]), [null, [0, 2]])
    assert.deepEqual(send(1, []), [null, null])
    assert.isNull(send(2, [0]))
    assert.isNull(send(0, [3]))
    assert.isNull(send(0, [0, 1]))
  })

  test('{title}: {is}')
    .with([
      {
        title: 'enough right',
        answers: [[1], [0, 2]],
        handedIn: true,
        before: false,
        is: 'passed',
      },
      {
        title: 'cut off, but enough',
        answers: [[1], null],
        handedIn: false,
        before: false,
        is: 'passed',
      },
      {
        title: 'handed in with a gap',
        answers: [[0], null],
        handedIn: true,
        before: false,
        is: 'failed',
      },
      {
        title: 'cut off with a gap',
        answers: [[0], null],
        handedIn: false,
        before: false,
        is: 'interrupted',
      },
      {
        title: 'cut off a second time',
        answers: [[0], null],
        handedIn: false,
        before: true,
        is: 'failed',
      },
      {
        title: 'cut off after the last answer',
        answers: [[0], [1]],
        handedIn: false,
        before: false,
        is: 'failed',
      },
    ])
    .run(({ assert }, { answers, handedIn, before, is }) => {
      const { status } = endOfAttempt({
        questions: [one, two],
        answers,
        needed: 1,
        handedIn,
        excusedBefore: before,
      })
      assert.equal(status, is)
    })
})

test.group('Skill tests: waiting and expiry', () => {
  const ago = (days: number) => addDays(NOW, -days)
  const at = (status: 'passed' | 'failed' | 'interrupted', days: number) => ({
    status,
    finishedAt: ago(days),
  })

  test('a pass is valid for a year', ({ assert }) => {
    assert.equal(validUntil(NOW).toISOString(), '2027-06-15T12:00:00.000Z')
  })

  test('thirty days after a test that was not passed', ({ assert }) => {
    assert.isNull(nextStart([], NOW))
    assert.deepEqual(nextStart([at('failed', 29)], NOW), addDays(NOW, 1))
    assert.isNull(nextStart([at('failed', 30)], NOW))
  })

  test('a pass can be renewed in its last thirty days', ({ assert }) => {
    assert.deepEqual(nextStart([at('passed', 10)], NOW), addDays(validUntil(ago(10)), -30))
    assert.isNull(nextStart([at('passed', 340)], NOW))
    assert.isNull(nextStart([at('passed', 400)], NOW))
    // A renewal that went wrong waits like any other.
    assert.deepEqual(nextStart([at('passed', 345), at('failed', 5)], NOW), addDays(NOW, 25))
  })

  test('a try that was cut off is no reason to wait', ({ assert }) => {
    assert.isNull(nextStart([at('interrupted', 0)], NOW))
    assert.isTrue(wasExcusedRecently([at('interrupted', 29)], NOW))
    assert.isFalse(wasExcusedRecently([at('interrupted', 31), at('failed', 1)], NOW))
  })
})

test.group('Skill tests: questions', () => {
  const options = [
    { text: 'yes', right: true },
    { text: 'no', right: false },
  ]

  test('refuses what cannot be answered', ({ assert }) => {
    assert.isNull(questionProblem({ prompt: 'Really?', options }))
    const problems = [
      { prompt: ' ', options },
      { prompt: 'x'.repeat(2001), options },
      { prompt: 'Really?', options: [options[0]] },
      { prompt: 'Really?', options: options.map((option) => ({ ...option, right: false })) },
      { prompt: 'Really?', options: options.map((option) => ({ ...option, right: true })) },
      { prompt: 'Really?', options: [...options, { text: ' no ', right: false }] },
      { prompt: 'Really?', options: [...options, { text: '', right: false }] },
    ]
    for (const question of problems) assert.isString(questionProblem(question))
  })

  test('reads a file with code, notes and several right answers', ({ assert }) => {
    const { questions, problems } = parseQuestionFile(
      [
        '\uFEFFNotes for whoever edits this.',
        '',
        '## What does this print?',
        '```js',
        '## not a question',
        '- [x] not an answer',
        '```',
        '- [x] nothing',
        '- [ ] `1`',
        '',
        '## Which are even?',
        '* [X] 2',
        '* [ ] 3',
        '* [x] 4',
      ].join('\r\n')
    )
    assert.deepEqual(problems, [])
    assert.deepEqual(questions, [
      {
        prompt: 'What does this print?\n```js\n## not a question\n- [x] not an answer\n```',
        options: [
          { text: 'nothing', right: true },
          { text: '`1`', right: false },
        ],
      },
      {
        prompt: 'Which are even?',
        options: [
          { text: '2', right: true },
          { text: '3', right: false },
          { text: '4', right: true },
        ],
      },
    ])
  })

  test('names the lines that are wrong', ({ assert }) => {
    const linesOf = (...lines: string[]) =>
      parseQuestionFile(lines.join('\n')).problems.map((problem) => problem.line)
    assert.deepEqual(linesOf('just text'), [1])
    assert.deepEqual(linesOf('## A?', '- [x] a', '- [ ] b', 'stray'), [4])
    assert.deepEqual(linesOf('## A?', '- [ ] a', '- [ ] b', '## B?', '- [x] a'), [1, 4])
    assert.deepEqual(linesOf('## A?', '- [x] a', '- [ ] b', '## a?', '- [x] a', '- [ ] b'), [4])
    assert.deepEqual(linesOf('## A?', '```', '- [x] a', '- [ ] b'), [1, 1])
    assert.deepEqual(linesOf('PK\0\u0003'), [1])
  })
})
