import { test } from '@japa/runner'
import { agreement, type Suggestion } from '#domain/score_agreement'

/** Suggestions of one interview each, spread over companies. */
const many = (
  count: number,
  overrides: Partial<Suggestion> | ((index: number) => Partial<Suggestion>) = {},
  companies = 3
): Suggestion[] =>
  Array.from({ length: count }, (_, index) => ({
    model: 'model-a',
    title: 'Slow queries',
    companyId: index % companies,
    interviewId: index,
    suggested: 3,
    correction: null,
    ...(typeof overrides === 'function' ? overrides(index) : overrides),
  }))

test.group('Agreement of scores and corrections', () => {
  test('counted by hand', ({ assert }) => {
    // Twenty suggestions of 3. Eight were looked at: 4, 4, 5, 2, 2, 2, 3, none.
    const given = [4, 4, 5, 2, 2, 2, 3, null]
    const [{ model, rows, leftOut }] = agreement(
      many(20, (index) => (index < given.length ? { correction: { score: given[index] } } : {}))
    )
    assert.equal(model, 'model-a')
    assert.isFalse(leftOut)
    assert.deepEqual(rows, [
      {
        title: 'Slow queries',
        suggestions: 20,
        corrected: 8,
        // Seven were changed, one was confirmed.
        keptShare: 13 / 20,
        changes: {
          higher: 3,
          lower: 3,
          same: 1,
          scoreAdded: 0,
          scoreRemoved: 1,
          // 1 + 1 + 2 - 1 - 1 - 1 + 0 over the seven with a score.
          average: 1 / 7,
        },
      },
    ])
  })

  test('a score given where the model had none is a change without points', ({ assert }) => {
    const [{ rows }] = agreement(
      many(10, (index) => ({ suggested: null, correction: index < 5 ? { score: 4 } : null }))
    )
    assert.deepInclude(rows[0], { corrected: 5, keptShare: 0.5 })
    assert.deepInclude(rows[0].changes!, { scoreAdded: 5, higher: 0, average: null })
  })

  test('few corrections are not spelled out', ({ assert }) => {
    const [{ rows }] = agreement(
      many(12, (index) => (index < 4 ? { correction: { score: 1 } } : {}))
    )
    assert.deepInclude(rows[0], {
      suggestions: 12,
      corrected: null,
      keptShare: null,
      changes: null,
    })
    const [none] = agreement(many(12))
    assert.deepInclude(none.rows[0], { corrected: 0, keptShare: 1, changes: null })
  })

  test('a topic of too few interviews or companies is not shown', ({ assert }) => {
    assert.deepEqual(agreement(many(9)), [])
    assert.deepEqual(agreement(many(50, {}, 2)), [])
    // The same interview ten times over is one.
    assert.deepEqual(agreement(many(10, { interviewId: 1 })), [])
  })

  test('rare topics are counted together, or only mentioned', ({ assert }) => {
    const rare = many(12, (index) => ({ title: `Our secret project ${index}` }))
    const [{ rows, leftOut }] = agreement([...many(10), ...rare])
    assert.deepEqual(
      rows.map(({ title, suggestions }) => [title, suggestions]),
      [
        ['Slow queries', 10],
        [null, 12],
      ]
    )
    assert.isFalse(leftOut)

    const few = agreement([...many(10), ...rare.slice(0, 4)])
    assert.lengthOf(few[0].rows, 1)
    assert.isTrue(few[0].leftOut)
    assert.notInclude(JSON.stringify(few), 'secret')
  })

  test('titles are the same whatever their case and spaces, models are not', ({ assert }) => {
    const found = agreement([
      ...many(10, (index) => ({ title: index % 2 ? 'Slow queries' : ' slow  Queries ' })),
      ...many(10, { model: 'model-b' }),
    ])
    assert.deepEqual(
      found.map(({ model, rows }) => [model, rows.map(({ suggestions }) => suggestions)]),
      [
        ['model-a', [10]],
        ['model-b', [10]],
      ]
    )
  })
})
