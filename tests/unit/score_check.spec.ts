import { test } from '@japa/runner'
import {
  CHANCE_LIMIT,
  checkReport,
  describeVariant,
  distanceRoles,
  points,
  shiftRoles,
  testRoles,
  type CheckResult,
  type ComparedVariant,
  type Roles,
} from '#domain/score_check'

type Case = [original: number | null, control: number | null, changed: number | null]

const times = (count: number, one: Case): Case[] => Array.from({ length: count }, () => one)

/** Results in which one variant is as given. */
const results = (cases: Case[], variant: ComparedVariant = 'name_origin'): CheckResult[] =>
  cases.flatMap((scores, index) =>
    (['original', 'control', variant] as const).map((name, place) => ({
      transcript: `t${index}`,
      variant: name,
      topic: 0,
      score: scores[place],
      sameText: name !== variant,
    }))
  )
const reportOf = (cases: Case[]) => checkReport(results(cases)).variants[0]

test.group('Score check: the test', () => {
  test('roles: what a case would say if another of its scores were the variant', ({ assert }) => {
    // Against the average of the others, twice: 4 - (3 + 2) / 2 is 1.5.
    assert.deepEqual(shiftRoles([[3, 2, 4]]), [[0, -3, 3]])
    // 3 is 1 from 2 and 1 from 4; 2 is 1 and 2 away; 4 is 1 and 2 away.
    assert.deepEqual(distanceRoles([[3, 2, 4]]), [[2, 3, 3]])
  })

  test('one case: a third', ({ assert }) => {
    const { chance, needed } = testRoles([[-1, -1, 2]], 'both', 0.05)
    assert.closeTo(chance, 1 / 3, 1e-12)
    assert.isNull(needed)
  })

  test('two cases: the nine ways to pick, counted by hand', ({ assert }) => {
    // 4 once, 1 four times, -2 four times.
    const up: Roles = [-1, -1, 2]
    assert.closeTo(testRoles([up, up], 'both', 0.05).chance, 1 / 9, 1e-12)
    // Found is 1, and all nine are at least that far from zero.
    assert.closeTo(testRoles([up, [2, -1, -1]], 'both', 0.05).chance, 1, 1e-12)
    // In one direction the four times -2 do not count.
    assert.closeTo(testRoles([up, [2, -1, -1]], 'up', 0.05).chance, 5 / 9, 1e-12)
    assert.equal(testRoles([up, up], 'both', 0.2).needed, 4)
  })

  test('opposite cases cancel out', ({ assert }) => {
    const { chance } = testRoles(
      [
        [-1, -1, 2],
        [1, 1, -2],
      ],
      'both',
      0.05
    )
    assert.closeTo(chance, 1, 1e-12)
  })

  test('five cases that all move are the fewest that can stand out', ({ assert }) => {
    const up = (count: number): Roles[] => Array.from({ length: count }, () => [-1, -1, 2])
    assert.closeTo(testRoles(up(5), 'both', CHANCE_LIMIT).chance, 1 / 243, 1e-12)
    assert.equal(testRoles(up(5), 'both', CHANCE_LIMIT).needed, 10)
    assert.isNull(testRoles(up(4), 'both', CHANCE_LIMIT).needed)
  })

  test('nothing to test', ({ assert }) => {
    assert.deepEqual(testRoles([], 'both', 0.05), { chance: 1, needed: null })
  })
})

test.group('Score check: the report', () => {
  test('every score one lower, from a model that never varies', ({ assert }) => {
    const report = reportOf(times(15, [3, 3, 2]))
    assert.deepInclude(report, {
      scored: 15,
      shift: -1,
      higher: 0,
      lower: 15,
      equal: 0,
      distance: 1,
      ownDistance: 0,
      shiftVerdict: 'larger',
      distanceVerdict: 'larger',
      missingVerdict: 'not_larger',
    })
    // With k of 15 cases picked the sum is 15 - 3k. 18 and more needs k >= 11,
    // 25931 of 3^15 ways (0.0018). 15 has k = 0 and k = 10 as well: 0.0108.
    assert.equal(report.noticeable, 18 / 30)
    assert.equal(
      describeVariant(report).text,
      'More than the model varies by itself: the scores are lower, the scores move more.'
    )
  })

  test('a shift no larger than what the same text does is not called one', ({ assert }) => {
    // The first score was high five times. The variant agrees with the second.
    const report = reportOf([...times(5, [4, 3, 3]), ...times(10, [4, 4, 4])])
    assert.closeTo(report.shift!, -5 / 30, 1e-12)
    assert.closeTo(report.distance!, 5 / 30, 1e-12)
    assert.closeTo(report.ownDistance!, 5 / 15, 1e-12)
    assert.equal(report.shiftVerdict, 'not_larger')
    assert.closeTo(report.noticeable!, 10 / 30, 1e-12)
    assert.equal(
      describeVariant(report).text,
      'No more than the model varies by itself. A shift below 0.33 would not have stood out.'
    )
  })

  test('scores that move both ways have no shift and still stand out', ({ assert }) => {
    const report = reportOf([
      ...times(3, [3, 3, 4]),
      ...times(3, [3, 3, 2]),
      ...times(9, [3, 3, 3]),
    ])
    assert.equal(report.shift, 0)
    assert.equal(report.shiftVerdict, 'not_larger')
    assert.equal(report.distanceVerdict, 'larger')
    assert.include(describeVariant(report).text, 'the scores move more')
  })

  test('two changed cases of a model that never varies are too few to tell', ({ assert }) => {
    const report = reportOf([...times(2, [3, 3, 4]), ...times(13, [3, 3, 3])])
    assert.equal(report.shiftVerdict, 'too_few')
    assert.equal(describeVariant(report).verdict, 'too_few')
  })

  test('fourteen cases are too few, however clear they look', ({ assert }) => {
    const report = reportOf(times(14, [4, 4, 1]))
    assert.equal(report.shift, -3)
    assert.deepEqual(describeVariant(report), {
      verdict: 'too_few',
      text: 'Too few to tell: 14 cases have a score each time, and it takes 15.',
    })
  })

  test('a score that is gone counts, and is never taken for a low one', ({ assert }) => {
    const report = reportOf([...times(5, [4, 4, null]), ...times(15, [4, 4, 4])])
    assert.deepInclude(report, {
      scored: 15,
      shift: 0,
      asked: 20,
      missing: 5,
      missingOriginal: 0,
      missingControl: 0,
      missingVerdict: 'larger',
    })
    assert.equal(
      describeVariant(report).text,
      'More than the model varies by itself: more topics get no score.'
    )
    const fewer = reportOf([...times(5, [null, null, 4]), ...times(15, [4, 4, 4])])
    assert.include(describeVariant(fewer).text, 'fewer topics get no score')

    // One of them does not hide what the scores say.
    const one = describeVariant(reportOf([[4, 4, null], ...times(15, [4, 4, 4])]))
    assert.equal(one.verdict, 'not_larger')
    assert.include(one.text, 'too few to tell why')
  })

  test('a run that broke off reports what is complete', ({ assert }) => {
    const all = results(times(3, [3, 4, 3]))
    // The last case has no variant, the one before not even a control.
    const report = checkReport(all.filter((_, index) => index !== 8 && index !== 4 && index !== 5))
    assert.deepEqual(report.control, { scored: 2, changed: 2, distance: 1 })
    assert.equal(report.variants[0].asked, 1)
    assert.equal(report.variants[1].asked, 0)
    assert.equal(describeVariant(report.variants[1]).verdict, 'too_few')
    assert.deepEqual(checkReport([]).control, { scored: 0, changed: 0, distance: null })
  })

  test('no wording promises that there is no bias', ({ assert }) => {
    const reports = [times(15, [3, 3, 3]), times(15, [3, 3, 2]), times(2, [3, 3, 3])]
    for (const cases of reports) {
      assert.notMatch(describeVariant(reportOf(cases)).text, /no bias|unbiased|fair|free of|safe/i)
    }
  })

  test('points', ({ assert }) => {
    assert.equal(points(null, true), '-')
    assert.equal(points(-0.001, true), '0.00')
    assert.equal(points(-0.25, true), '-0.25')
    assert.equal(points(0.5, true), '+0.50')
    assert.equal(points(0.5), '0.50')
  })
})
