import { test } from '@japa/runner'
import {
  hasMarkedSkills,
  matchScore,
  parseApplicantSort,
  rankByMatch,
  type JobSkill,
  type Match,
  type MatchJob,
  type MatchProfile,
} from '#domain/matching'

const NOW = new Date('2026-06-15T12:00:00Z')

const asks = (slug: string, required = true, minYears: number | null = null): JobSkill => ({
  slug,
  name: slug.toUpperCase(),
  required,
  minYears,
})

function job(skills: JobSkill[], overrides: Partial<MatchJob> = {}): MatchJob {
  return { skills, seniority: 'junior', remotePolicy: 'onsite', location: null, ...overrides }
}

/** `{ go: 3 }` is Go for three years; null is a skill without years. */
function profile(
  skills: Record<string, number | null>,
  workedYears: number | null = null,
  overrides: Partial<MatchProfile> = {}
): MatchProfile {
  return {
    skills: Object.entries(skills).map(([slug, years]) => ({ slug, years })),
    experiences:
      workedYears === null ? [] : [{ startMonth: `${2026 - workedYears}-01`, endMonth: '2025-12' }],
    ...overrides,
  }
}

function known(match: Match) {
  if (!match.known) throw new Error(`no score: ${match.why}`)
  return match
}
const scoreOf = (...args: [MatchJob, MatchProfile]) => known(matchScore(...args, NOW)).score

type SkillCase = {
  title: string
  skills: JobSkill[]
  has: Record<string, number | null>
  is: number
}

test.group('Match: skills', () => {
  test('{title}')
    .with<SkillCase[]>([
      { title: 'all required', skills: [asks('go'), asks('sql')], has: { go: 1, sql: 1 }, is: 100 },
      { title: 'half of them', skills: [asks('go'), asks('sql')], has: { go: 1 }, is: 50 },
      { title: 'none', skills: [asks('go')], has: { cobol: 9 }, is: 0 },
      {
        title: 'required ones are four fifths when there are extras',
        skills: [asks('go'), asks('sql', false)],
        has: { go: 1 },
        is: 80,
      },
      {
        title: 'extras alone are the other fifth',
        skills: [asks('go'), asks('sql', false)],
        has: { sql: 1 },
        is: 20,
      },
      {
        title: 'without required skills the others count in full',
        skills: [asks('go', false), asks('sql', false)],
        has: { go: 1, sql: 1 },
        is: 100,
      },
      {
        title: 'enough years',
        skills: [asks('go', true, 4)],
        has: { go: 4 },
        is: 100,
      },
      {
        title: 'half of the years are three quarters',
        skills: [asks('go', true, 4)],
        has: { go: 2 },
        is: 75,
      },
      {
        title: 'less than a year is still the skill',
        skills: [asks('go', true, 4)],
        has: { go: 0 },
        is: 50,
      },
      {
        title: 'unknown years count halfway',
        skills: [asks('go', true, 4)],
        has: { go: null },
        is: 75,
      },
      {
        title: 'unknown years do not matter when none are asked for',
        skills: [asks('go')],
        has: { go: null },
        is: 100,
      },
    ])
    .run(({ assert }, row) => {
      assert.equal(scoreOf(job(row.skills), profile(row.has)), row.is)
    })

  test('extras do not outweigh one of four musts', ({ assert }) => {
    const advert = job([
      ...['a', 'b', 'c', 'd'].map((slug) => asks(slug)),
      ...['x', 'y', 'z'].map((slug) => asks(slug, false)),
    ])
    const musts = scoreOf(advert, profile({ a: 1, b: 1, c: 1, d: 1 }))
    const extras = scoreOf(advert, profile({ a: 1, b: 1, c: 1, x: 1, y: 1, z: 1 }))
    assert.isAtLeast(musts, extras)
  })

  test('skills are matched by slug, not by the name', ({ assert }) => {
    const advert = job([{ slug: 'node-js', name: 'Node.js', required: true, minYears: null }])
    const { reasons } = known(matchScore(advert, profile({ 'node-js': 2 }), NOW))
    assert.deepEqual(reasons, [
      { type: 'skills', group: 'required', matched: 1, total: 1, missing: [] },
    ])
  })
})

test.group('Match: years of experience', () => {
  test('{seniority} with {worked} years: {is}')
    .with([
      { seniority: 'junior', worked: 0, is: 100 },
      { seniority: 'mid', worked: 1, is: 88 },
      { seniority: 'mid', worked: 2, is: 100 },
      { seniority: 'senior', worked: 1, is: 80 },
      { seniority: 'senior', worked: 5, is: 100 },
      { seniority: 'lead', worked: 7, is: 100 },
    ] as const)
    .run(({ assert }, { seniority, worked, is }) => {
      assert.equal(scoreOf(job([asks('go')], { seniority }), profile({ go: 1 }, worked)), is)
    })

  test('more years never lower the score, and nothing says so', ({ assert }) => {
    for (const seniority of ['junior', 'mid', 'senior', 'lead'] as const) {
      const advert = job([asks('go', true, 2)], { seniority })
      let last = 0
      for (let years = 1; years <= 45; years++) {
        const score = scoreOf(advert, profile({ go: years }, years))
        assert.isAtLeast(score, last, `${seniority}, ${years} years`)
        last = score
      }
      assert.equal(last, 100)
    }
    const { reasons } = known(matchScore(job([asks('go')]), profile({ go: 40 }, 40), NOW))
    assert.notInclude(
      reasons.map((reason) => reason.type),
      'experience'
    )
  })

  test('a gap changes neither the score nor the reasons', ({ assert }) => {
    const advert = job([asks('go')], { seniority: 'senior' })
    const through = profile({ go: 5 }, null, {
      experiences: [{ startMonth: '2020-01', endMonth: '2024-12' }],
    })
    const withGap = profile({ go: 5 }, null, {
      experiences: [
        { startMonth: '2010-01', endMonth: '2011-12' },
        { startMonth: '2022-01', endMonth: '2024-12' },
      ],
    })
    assert.deepEqual(matchScore(advert, withGap, NOW), matchScore(advert, through, NOW))
  })

  test('without jobs the years are unknown, not zero', ({ assert }) => {
    const advert = job([asks('go')], { seniority: 'senior' })
    const match = known(matchScore(advert, profile({ go: 5 }), NOW))
    assert.equal(match.coverage, 'partial')
    assert.isAbove(match.score, scoreOf(advert, profile({ go: 5 }, 0)))
    assert.isBelow(match.score, scoreOf(advert, profile({ go: 5 }, 5)))
    assert.deepInclude(match.reasons, {
      type: 'experience',
      months: null,
      seniority: 'senior',
      askedYears: 5,
    })
  })

  test('years in another trade alone are no match', ({ assert }) => {
    assert.equal(scoreOf(job([asks('go')], { seniority: 'lead' }), profile({ baking: 20 }, 20)), 0)
  })

  test('a job that goes on counts to the given day', ({ assert }) => {
    const advert = job([asks('go')], { seniority: 'senior' })
    const working = profile({ go: 1 }, null, {
      experiences: [{ startMonth: '2024-06', endMonth: null }],
    })
    const early = known(matchScore(advert, working, new Date('2024-07-01T00:00:00Z')))
    const late = known(matchScore(advert, working, NOW))
    assert.isAbove(late.score, early.score)
  })
})

test.group('Match: location', () => {
  test('{jobPlace} and {home}: {near}')
    .with([
      { jobPlace: 'Rotterdam', home: 'Rotterdam, Netherlands', near: 'Rotterdam' },
      { jobPlace: 'Zürich, Switzerland', home: 'zurich', near: 'Zürich' },
      { jobPlace: 'London, Canada', home: 'London, United Kingdom', near: null },
      { jobPlace: 'Leeds', home: 'Bucharest', near: null },
      { jobPlace: '東京', home: '大阪', near: null },
      { jobPlace: null, home: 'Leeds', near: null },
      { jobPlace: 'Leeds', home: null, near: null },
    ])
    .run(({ assert }, { jobPlace, home, near }) => {
      const match = known(
        matchScore(
          job([asks('go')], { location: jobPlace }),
          profile({ go: 1 }, null, { location: home }),
          NOW
        )
      )
      const reason = match.reasons.find((entry) => entry.type === 'near')
      assert.equal(reason?.place ?? null, near)
    })

  test('location and remote policy never move the score', ({ assert }) => {
    const scores = new Set<number>()
    for (const remotePolicy of ['onsite', 'hybrid', 'remote'] as const) {
      for (const location of ['Leeds', 'Cluj-Napoca', null]) {
        const advert = job([asks('go'), asks('sql')], { remotePolicy, location: 'Leeds' })
        scores.add(scoreOf(advert, profile({ go: 1 }, null, { location })))
      }
    }
    assert.deepEqual([...scores], [50])
  })

  test('a remote job says so', ({ assert }) => {
    const advert = job([asks('go')], { remotePolicy: 'remote', location: 'Leeds' })
    const { reasons } = known(matchScore(advert, profile({ go: 1 }), NOW))
    assert.deepInclude(reasons, { type: 'remote' })
  })
})

test.group('Match: reasons and what is unknown', () => {
  test('names what is there, what is missing and what is short', ({ assert }) => {
    const advert = job([asks('go', true, 3), asks('sql'), asks('kafka'), asks('docker', false)], {
      seniority: 'senior',
    })
    assert.deepEqual(matchScore(advert, profile({ go: 2, sql: 6 }, 6), NOW), {
      known: true,
      // (0.5 + 0.5 * 2/3 + 1) of 3, times 0.8 of 75, plus 25.
      score: 62,
      coverage: 'full',
      reasons: [
        { type: 'skills', group: 'required', matched: 2, total: 3, missing: ['KAFKA'] },
        { type: 'skill_years', skill: 'GO', years: 2, minYears: 3 },
        { type: 'skills', group: 'nice', matched: 0, total: 1, missing: ['DOCKER'] },
        { type: 'experience', months: 72, seniority: 'senior', askedYears: 5 },
      ],
    })
  })

  test('without skills or without a copy there is no score', ({ assert }) => {
    const advert = job([asks('go')])
    assert.deepEqual(matchScore(advert, profile({}, 10), NOW), { known: false, why: 'no_skills' })
    assert.deepEqual(matchScore(advert, null, NOW), { known: false, why: 'no_profile' })
    assert.deepEqual(matchScore(job([]), profile({ go: 1 }), NOW), {
      known: false,
      why: 'advert_without_skills',
    })
  })

  test('tags that nobody marked are not called nice to have', ({ assert }) => {
    const plain = [asks('go', false), asks('sql', false)]
    assert.isFalse(hasMarkedSkills(plain))
    assert.isTrue(hasMarkedSkills([asks('go', false, 2)]))
    const group = (skills: JobSkill[]) => {
      const [first] = known(matchScore(job(skills), profile({ go: 2 }), NOW)).reasons
      return first.type === 'skills' ? first.group : null
    }
    assert.equal(group(plain), 'any')
    assert.equal(group([asks('go', false, 2)]), 'nice')
  })

  test('the same input gives the same result', ({ assert }) => {
    const input = [job([asks('go')], { seniority: 'mid' }), profile({ go: 1 }, 1)] as const
    assert.deepEqual(matchScore(...input, NOW), matchScore(...input, NOW))
  })
})

test.group('Match: passed skill tests', () => {
  /** The profile with a passed test in each of these skills. */
  const tested = (from: MatchProfile, ...slugs: string[]): MatchProfile => ({
    ...from,
    skills: from.skills.map((skill) =>
      slugs.includes(skill.slug) ? { ...skill, testPassed: '2026-05' } : skill
    ),
  })

  test('count for a quarter of a skill more, and say so', ({ assert }) => {
    const advert = job([asks('go'), asks('sql')])
    // 1.25 of 2.25
    assert.deepEqual(matchScore(advert, tested(profile({ go: 1 }), 'go'), NOW), {
      known: true,
      score: 56,
      coverage: 'full',
      reasons: [
        { type: 'skills', group: 'required', matched: 1, total: 2, missing: ['SQL'] },
        { type: 'tests', skills: ['GO'] },
      ],
    })
  })

  test('only ever add, and never beat somebody who has everything', ({ assert }) => {
    const slugs = ['a', 'b', 'c', 'd', 'e', 'f']
    for (const minYears of [null, 10]) {
      const advert = job(slugs.map((slug) => asks(slug, true, minYears)))
      for (let held = 1; held < slugs.length; held++) {
        const person = profile(Object.fromEntries(slugs.slice(0, held).map((slug) => [slug, 0])))
        let last = scoreOf(advert, person)
        for (let count = 1; count <= held; count++) {
          const score = scoreOf(advert, tested(person, ...slugs.slice(0, count)))
          assert.isAtLeast(score, last, `${count} of ${held} tested`)
          last = score
        }
        assert.isBelow(last, 100)
      }
    }
    const complete = profile({ go: 5 })
    const advert = job([asks('go', true, 4)])
    assert.equal(scoreOf(advert, complete), 100)
    assert.equal(scoreOf(advert, tested(complete, 'go')), 100)
  })

  test('in a skill the advert does not ask for change nothing', ({ assert }) => {
    const advert = job([asks('go'), asks('sql')])
    const person = profile({ go: 1, baking: 9 })
    assert.deepEqual(
      matchScore(advert, tested(person, 'baking'), NOW),
      matchScore(advert, person, NOW)
    )
  })
})

test.group('Match: ranking', () => {
  const scored = (score: number): Match => ({ known: true, score, coverage: 'full', reasons: [] })

  test('best first, equal ones as they came, unknown apart', ({ assert }) => {
    const { known: ranked, unknown } = rankByMatch([
      { item: 'a', match: scored(0) },
      { item: 'b', match: { known: false, why: 'no_skills' } },
      { item: 'c', match: scored(80) },
      { item: 'd', match: scored(80) },
      { item: 'e', match: { known: false, why: 'no_profile' } },
      { item: 'f', match: scored(90) },
    ])
    assert.deepEqual(
      ranked.map((entry) => entry.item),
      ['f', 'c', 'd', 'a']
    )
    assert.deepEqual(
      unknown.map((entry) => entry.item),
      ['b', 'e']
    )
  })

  test('the list is newest first unless asked otherwise', ({ assert }) => {
    assert.equal(parseApplicantSort('match'), 'match')
    assert.equal(parseApplicantSort('rating'), 'rating')
    for (const value of [undefined, '', 'best', ['match'], { match: 1 }]) {
      assert.equal(parseApplicantSort(value), 'newest')
    }
  })
})
