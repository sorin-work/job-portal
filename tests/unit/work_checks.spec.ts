import { test } from '@japa/runner'
import {
  FEW,
  FEW_AFTER_PIECES,
  LOTS,
  MIN_REVIEWED,
  WORK_LIMITS,
  agreementOf,
  byName,
  chooseReviewer,
  describeAgreement,
  describeShare,
  drawsMissing,
  inOrder,
  isDrawn,
  nothingYet,
  percent,
  rangeOf,
  reviewProblems,
  type Pair,
  type Reviewer,
} from '#domain/work_checks'
import { piecesFromCsv } from '#domain/work_file'
import { lotOf } from '#services/work_check_service'

const times = <T>(count: number, value: T) => Array.from({ length: count }, () => value)

test.group('The draw', () => {
  test('a piece draws the same lot whenever it comes, and another project another one', ({
    assert,
  }) => {
    assert.equal(lotOf('seed', 'draw', 'piece-1'), lotOf('seed', 'draw', 'piece-1'))
    assert.notEqual(lotOf('seed', 'draw', 'piece-1'), lotOf('other', 'draw', 'piece-1'))
    assert.notEqual(lotOf('seed', 'draw', 'piece-1'), lotOf('seed', 'second', 'piece-1'))
  })

  test('ten percent are about ten percent, and the second look does not hang on the first', ({
    assert,
  }) => {
    const ids = Array.from({ length: 10_000 }, (_, index) => `piece-${index}`)
    const drawn = ids.filter((id) => isDrawn(lotOf('seed', 'draw', id), 10))
    assert.closeTo(drawn.length, 1000, 100)
    const second = drawn.filter((id) => isDrawn(lotOf('seed', 'second', id), 30))
    assert.closeTo(second.length / drawn.length, 0.3, 0.06)
  })

  test('all and none', ({ assert }) => {
    assert.isTrue(isDrawn(LOTS - 1, 100))
    assert.isFalse(isDrawn(0, 0))
    assert.isTrue(isDrawn(99_999, 10))
    assert.isFalse(isDrawn(100_000, 10))
  })

  test('what chance left out is made up for, but not with the first pieces', ({ assert }) => {
    const now = new Date('2027-03-20T12:00:00Z')
    const today = { lastAt: now, isOver: false }
    const lastWeek = { lastAt: new Date('2027-03-13T12:00:00Z'), isOver: false }
    // Three pieces today: more may come, so nothing yet.
    assert.equal(drawsMissing({ pieces: 3, drawn: 0, ...today }, now), 0)
    assert.equal(drawsMissing({ pieces: 3, drawn: 0, ...lastWeek }, now), 3)
    assert.equal(drawsMissing({ pieces: 3, drawn: 1, ...lastWeek }, now), 2)
    assert.equal(drawsMissing({ pieces: 2, drawn: 0, ...lastWeek }, now), 2)
    assert.equal(drawsMissing({ pieces: 3, drawn: 0, lastAt: now, isOver: true }, now), 3)
    assert.equal(drawsMissing({ pieces: FEW_AFTER_PIECES, drawn: 1, ...today }, now), FEW - 1)
    assert.equal(drawsMissing({ pieces: 500, drawn: 40, ...lastWeek }, now), 0)
  })
})

const reviewer = (userId: number): Reviewer => ({ key: `p${userId}`, userId })

test.group('Who reviews', () => {
  test('never the author, whatever the key says', ({ assert }) => {
    const [ana, ben] = [reviewer(1), reviewer(2)]
    const anaAsColleague = { key: 'u1', userId: 1 }
    const past = nothingYet()
    for (let round = 0; round < 5; round++) {
      assert.equal(
        chooseReviewer({ authorId: 1, other: null }, [ana, anaAsColleague, ben], past),
        ben
      )
    }
    assert.isNull(chooseReviewer({ authorId: 1, other: null }, [ana, anaAsColleague], past))
  })

  test('two looks are by two people', ({ assert }) => {
    const [ana, ben, cleo] = [reviewer(1), reviewer(2), reviewer(3)]
    const past = nothingYet()
    assert.equal(chooseReviewer({ authorId: 1, other: ben }, [ana, ben, cleo], past), cleo)
    assert.isNull(chooseReviewer({ authorId: 1, other: ben }, [ana, ben], past))
    // The same person with another key is no second person.
    assert.isNull(chooseReviewer({ authorId: 1, other: { key: 'u2', userId: 2 } }, [ben], past))
  })

  test('not the same pair twice in a row, and the work is shared', ({ assert }) => {
    const all = [1, 2, 3, 4].map(reviewer)
    const past = nothingYet()
    const chosen = Array.from(
      { length: 30 },
      () => chooseReviewer({ authorId: 1, other: null }, all, past)!.userId
    )
    for (const [index, id] of chosen.entries()) assert.notEqual(id, chosen[index - 1])
    for (const id of [2, 3, 4]) assert.equal(chosen.filter((one) => one === id).length, 10)
  })

  test('with only one other person it is always them', ({ assert }) => {
    const past = nothingYet()
    const pick = () => chooseReviewer({ authorId: 1, other: null }, [reviewer(2)], past)
    assert.equal(pick()?.userId, 2)
    assert.equal(pick()?.userId, 2)
  })
})

test.group('A review', () => {
  const criteria = [
    { name: 'Complete', text: '' },
    { name: 'Exact', text: '' },
  ]
  const met = { answer: 'met', remark: null } as const
  const not = (remark: string | null) => ({ answer: 'not_met', remark }) as const
  const none = (remark: string | null) => ({ answer: 'not_applicable', remark }) as const

  test('every criterion needs an answer, and "not met" a remark', ({ assert }) => {
    assert.equal(reviewProblems(criteria, [met, met]).size, 0)
    assert.deepEqual([...reviewProblems(criteria, [met]).keys()], [1])
    assert.deepEqual([...reviewProblems(criteria, [not(null), not('  ')]).keys()], [0, 1])
    assert.equal(reviewProblems(criteria, [met, not('Two ships are missing.')]).size, 0)
    assert.equal(reviewProblems(criteria, [none(null), none(null)]).size, 1)
    assert.equal(reviewProblems(criteria, [none(null), none('The link is dead.')]).size, 0)
  })

  test('in order is when nothing is "not met"', ({ assert }) => {
    assert.isTrue(inOrder([met, none(null)]))
    assert.isFalse(inOrder([met, not('No.')]))
    assert.isNull(inOrder([none(null), none(null)]))
  })
})

test.group('The numbers', () => {
  test('below the least number of pieces there is no share in it', ({ assert }) => {
    for (let total = 0; total < MIN_REVIEWED; total++) {
      for (const about of [{}, { criterion: true }, { all: true }]) {
        const { text, suggestsTalk } = describeShare({ good: 0, total }, about)
        assert.notInclude(text, '%')
        assert.isFalse(suggestsTalk)
        assert.equal(text, describeShare({ good: total, total }, about).text)
      }
    }
  })

  test('from there on with the number of pieces and how sure it is', ({ assert }) => {
    const { text } = describeShare({ good: 12, total: 16 })
    assert.equal(
      text,
      '12 of 16 reviewed pieces are in order, 75%. Only some pieces are looked at, so for all of the work it is probably somewhere between 51% and 90%.'
    )
    assert.include(describeShare({ good: 12, total: 16 }, { all: true }).text, 'no estimate')
    assert.include(describeShare({ good: 12, total: 16 }, { criterion: true }).text, 'Met in 12')
  })

  test('the range is that of Wilson and stays between nothing and all', ({ assert }) => {
    const { low, high } = rangeOf({ good: 15, total: 15 })
    assert.closeTo(low, 0.796, 0.001)
    assert.equal(high, 1)
    assert.isAtLeast(rangeOf({ good: 0, total: 15 }).low, 0)
    // More pieces, less doubt.
    const wide = rangeOf({ good: 12, total: 16 })
    const narrow = rangeOf({ good: 120, total: 160 })
    assert.isBelow(narrow.high - narrow.low, wide.high - wide.low)
  })

  test('a talk is suggested only when chance does not explain it', ({ assert }) => {
    // 75% of 16 can be bad luck, 75% of 160 is not.
    assert.isFalse(describeShare({ good: 12, total: 16 }).suggestsTalk)
    assert.isTrue(describeShare({ good: 113, total: 160 }).suggestsTalk)
    assert.isTrue(describeShare({ good: 12, total: 16 }, { all: true }).suggestsTalk)
    assert.isFalse(describeShare({ good: 15, total: 15 }).suggestsTalk)
  })

  test('nothing is called all or none that is not', ({ assert }) => {
    assert.equal(percent(299 / 300), '99%')
    assert.equal(percent(1 / 300), '1%')
    assert.equal(percent(1), '100%')
    assert.equal(percent(0), '0%')
  })

  test('agreement with few pieces says nothing but how few', ({ assert }) => {
    const none = describeAgreement([]).text
    assert.include(none, 'no pieces were reviewed twice')
    const pairs: Pair[] = times(MIN_REVIEWED - 1, [1, 1])
    assert.notInclude(describeAgreement(pairs).text, '%')
    assert.include(describeAgreement([[1, 1]]).text, '1 piece was')
    assert.include(describeAgreement([...pairs, [1, 0]]).text, `14 of ${MIN_REVIEWED}`)
  })

  test('agreement stands next to what chance would give', ({ assert }) => {
    const pairs: Pair[] = [...times<Pair>(16, [1, 1]), [1, 0], [0, 1], [0, 0], [0, 0]]
    const { same, byChance } = agreementOf(pairs)
    assert.equal(same, 18)
    // 17 of 20 said "in order" on either side.
    assert.closeTo(byChance, 0.85 * 0.85 + 0.15 * 0.15, 1e-9)
    assert.include(describeAgreement(pairs).text, '18 of 20 pieces, 90%. Chance alone')

    const apart: Pair[] = [...times<Pair>(18, [1, 1]), [1, 0], [0, 1]]
    assert.include(describeAgreement(apart).text, 'do not rely on the numbers')
    assert.include(describeAgreement(times<Pair>(20, [1, 1])).text, 'never answered differently')
  })

  test('people are in the order of their names', ({ assert }) => {
    const people = [
      { id: 3, name: 'Cleo' },
      { id: 2, name: 'Ana' },
      { id: 1, name: 'Ana' },
    ]
    assert.deepEqual(
      byName(people).map(({ id }) => id),
      [1, 2, 3]
    )
  })
})

test.group('A file of work', () => {
  const problem = (csv: string) => {
    const read = piecesFromCsv(csv)
    return 'problem' in read ? read.problem : null
  }

  test('columns in any order, with a name that is not read', ({ assert }) => {
    assert.deepEqual(
      piecesFromCsv(
        '\uFEFFID,place,Name,title,text,link\r\na1,7,"Pop, Ana",First,"Two\nlines",\r\n,8,Ben,,,\r\n'
      ),
      { pieces: [{ id: 'a1', place_id: '7', title: 'First', text: 'Two\nlines' }] }
    )
  })

  test('says what is wrong with it', ({ assert }) => {
    assert.include(problem('place;id;title\n1;a;b')!, 'commas')
    assert.include(problem('place,id\n1,a')!, '"title"')
    assert.include(problem('place,id,title,email\n1,a,b,c')!, '"email"')
    assert.include(problem('place,id,id,title\n1,a,b,c')!, 'once')
    assert.include(problem('place,id,title\n')!, 'no piece')
    assert.include(problem('place,id,title\n1,"a,b')!, 'a quote without an end')
    assert.include(problem('place,id,title\n1,a,M\uFFFDller')!, 'UTF-8')
    assert.include(problem('x'.repeat(WORK_LIMITS.fileSize + 1))!, 'too large')
    const many = Array.from({ length: WORK_LIMITS.file + 1 }, (_, index) => `1,a${index},b`)
    assert.include(problem(`place,id,title\n${many.join('\n')}`)!, 'can have 1000')
  })
})
