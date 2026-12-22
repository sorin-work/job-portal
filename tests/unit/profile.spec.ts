import { test } from '@japa/runner'
import {
  educationProblem,
  experienceProblem,
  formatDuration,
  formatPeriod,
  formatSkillDetail,
  formatStudyYears,
  makeSnapshot,
  readSnapshot,
  skillProblem,
  totalExperienceMonths,
  type ProfileSnapshot,
} from '#domain/profile'

const now = new Date('2026-12-22T12:00:00Z')
const job = (startMonth: string, endMonth: string | null = null) => ({ startMonth, endMonth })

test.group('totalExperienceMonths', () => {
  const cases: Array<[string, Array<ReturnType<typeof job>>, number]> = [
    ['no jobs', [], 0],
    ['the first and the last month count', [job('2020-01', '2020-03')], 3],
    ['a job within one month', [job('2020-01', '2020-01')], 1],
    ['still there counts up to this month', [job('2026-01')], 12],
    ['a gap does not count', [job('2020-01', '2020-02'), job('2021-01', '2021-02')], 4],
    ['overlapping months count once', [job('2020-01', '2020-06'), job('2020-04', '2020-09')], 9],
    ['changing jobs within a month', [job('2020-01', '2020-03'), job('2020-03', '2020-05')], 5],
    ['a job inside another', [job('2019-01', '2020-12'), job('2019-06', '2019-08')], 24],
    [
      'a long job after a short one that began with it',
      [job('2020-01', '2020-02'), job('2020-01', '2020-12')],
      12,
    ],
    ['the order does not matter', [job('2021-01', '2021-02'), job('2020-01', '2021-01')], 14],
    ['two current jobs', [job('2026-10'), job('2026-07')], 6],
    ['months still to come do not count', [job('2026-11', '2027-06'), job('2027-01')], 2],
  ]
  for (const [title, jobs, months] of cases) {
    test(title, ({ assert }) => assert.equal(totalExperienceMonths(jobs, now), months))
  }
})

test.group('Profile entries: what is refused', () => {
  test('months', ({ assert }) => {
    const field = (startMonth: string, endMonth: string | null = null) =>
      experienceProblem({ startMonth, endMonth }, now)?.field ?? null

    assert.isNull(field('2020-01'))
    assert.isNull(field('2026-12', '2026-12'))
    assert.equal(field('2027-01'), 'startMonth')
    assert.equal(field('2020-13'), 'startMonth')
    assert.equal(field('-05'), 'startMonth')
    assert.equal(field('0020-05'), 'startMonth')
    assert.equal(field('2020-05', '2020-04'), 'endMonth')
    assert.equal(field('2020-05', '2020-'), 'endMonth')
    assert.equal(field('2020-05', '2027-01'), 'endMonth')
  })

  test('years of study; an expected end may be ahead', ({ assert }) => {
    assert.isNull(educationProblem({}, now))
    assert.isNull(educationProblem({ startYear: 2024, endYear: 2029 }, now))
    assert.equal(educationProblem({ startYear: 2024, endYear: 2023 }, now)?.field, 'endYear')
    assert.equal(educationProblem({ endYear: 2099 }, now)?.field, 'endYear')
    assert.equal(educationProblem({ startYear: 12 }, now)?.field, 'startYear')
  })

  test('skills without a letter that makes a slug', ({ assert }) => {
    assert.isNull(skillProblem({ name: 'C++' }))
    assert.isNull(skillProblem({ name: 'Élevage' }))
    assert.equal(skillProblem({ name: '日本語' })?.field, 'name')
    assert.equal(skillProblem({ name: '+++' })?.field, 'name')
  })
})

test.group('Profile wording', () => {
  test('durations and periods', ({ assert }) => {
    assert.equal(formatDuration(1), '1 month')
    assert.equal(formatDuration(12), '1 year')
    assert.equal(formatDuration(76), '6 years 4 months')
    assert.equal(formatPeriod(job('2021-03', '2023-06')), 'Mar 2021 to Jun 2023')
    assert.equal(formatPeriod(job('2021-03')), 'Mar 2021 to now')
  })

  test('skills and studies with parts missing', ({ assert }) => {
    assert.equal(formatSkillDetail({ level: 3, years: 5 }), 'Advanced, 5 years')
    assert.equal(formatSkillDetail({ level: null, years: 0 }), 'less than a year')
    assert.equal(formatSkillDetail({ level: null, years: null }), '')
    assert.equal(formatStudyYears({ startYear: 2014, endYear: 2018 }), '2014 to 2018')
    assert.equal(formatStudyYears({ startYear: null, endYear: 2018 }), 'until 2018')
    assert.equal(formatStudyYears({ startYear: 2024, endYear: null }), 'since 2024')
    assert.equal(formatStudyYears({ startYear: null, endYear: null }), '')
  })
})

test.group('Profile snapshots', () => {
  const empty = { skills: [], experiences: [], educations: [] }

  test('nothing to show for old, empty and unknown copies', ({ assert }) => {
    assert.isNull(readSnapshot(null))
    assert.isNull(readSnapshot(undefined))
    assert.isNull(readSnapshot(makeSnapshot(empty)))
    assert.isNull(readSnapshot({ version: 99 } as ProfileSnapshot))
  })
})
