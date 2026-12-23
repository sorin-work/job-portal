import { test } from '@japa/runner'
import { askedSkills, oftenAsked, testHint } from '#domain/asked_skills'
import { matchScore, type JobSkill, type MatchProfile } from '#domain/matching'

const NOW = new Date('2026-06-15T12:00:00Z')

const asks = (slug: string, required = true, minYears: number | null = null): JobSkill => ({
  slug,
  name: slug.toUpperCase(),
  required,
  minYears,
})

const profile = (skills: Record<string, number | null>, tested: string[] = []): MatchProfile => ({
  skills: Object.entries(skills).map(([slug, years]) => ({
    slug,
    years,
    ...(tested.includes(slug) ? { testPassed: '2026-05' } : {}),
  })),
  experiences: [],
})

/** An advert next to a profile, as a page has them. */
function pair(skills: JobSkill[], has: MatchProfile) {
  const job = { skills, seniority: 'mid', remotePolicy: 'remote', location: null } as const
  return { skills, match: matchScore({ ...job }, has, NOW) }
}

const asked = (skills: JobSkill[], has: MatchProfile) => {
  const { match } = pair(skills, has)
  return askedSkills(skills, match)
}

test.group('Asked skills: one advert', () => {
  test('each skill once: in the profile, short of years, or not in it', ({ assert }) => {
    const skills = [
      asks('go'),
      asks('kafka', true, 3),
      asks('sql', true, 2),
      asks('rust', true, 4),
      asks('c-plus-plus', false),
      asks('helm', false, 1),
    ]
    const result = asked(skills, profile({ go: 1, kafka: 1, sql: null, helm: 0 }, ['go']))
    assert.deepEqual(
      result!.map(({ slug, standing, years, tested }) => [slug, standing, years, tested]),
      [
        ['go', 'shown', null, true],
        ['kafka', 'years', 1, false],
        ['sql', 'years', null, false],
        ['rust', 'not_in_profile', null, false],
        ['c-plus-plus', 'not_in_profile', null, false],
        ['helm', 'years', 0, false],
      ]
    )
    assert.deepInclude(result![3], { name: 'RUST', required: true, minYears: 4 })
  })

  test('adverts whose tags nobody marked', ({ assert }) => {
    const result = asked([asks('go', false), asks('sql', false)], profile({ go: null }))
    assert.deepEqual(
      result!.map((skill) => skill.standing),
      ['shown', 'not_in_profile']
    )
  })

  test('nothing to compare is null and no list of everything', ({ assert }) => {
    assert.isNull(asked([asks('go')], profile({})))
    assert.isNull(asked([], profile({ go: 1 })))
  })

  test('no score gets through', ({ assert }) => {
    const text = JSON.stringify(asked([asks('go'), asks('sql')], profile({ go: 3 })))
    assert.notMatch(text, /score|match|percent|coverage/)
  })
})

test.group('Asked skills: several adverts', () => {
  const has = profile({ go: 5 })

  test('the three that most adverts ask for, with how many', ({ assert }) => {
    const adverts = [
      pair([asks('go'), asks('sql', false), asks('kafka'), asks('rust')], has),
      pair([asks('sql', false), asks('kafka'), asks('helm')], has),
      pair([asks('sql'), asks('helm', false), asks('perl')], has),
      pair([asks('sql'), asks('rust', false), asks('go')], has),
    ]
    assert.deepEqual(oftenAsked(adverts), {
      adverts: 4,
      skills: [
        { slug: 'sql', name: 'SQL', adverts: 4 },
        // Both of them have it as a must; helm and rust as one each, by name.
        { slug: 'kafka', name: 'KAFKA', adverts: 2 },
        { slug: 'helm', name: 'HELM', adverts: 2 },
      ],
    })
  })

  test('fewer than three adverts say nothing', ({ assert }) => {
    const two = [pair([asks('sql')], has), pair([asks('sql')], has)]
    assert.isNull(oftenAsked(two))
    // One without tags is nothing to count over.
    assert.isNull(oftenAsked([...two, pair([], has)]))
    assert.deepEqual(oftenAsked([...two, pair([asks('go')], has)]), {
      adverts: 3,
      skills: [{ slug: 'sql', name: 'SQL', adverts: 2 }],
    })
  })

  test('a skill of one advert is not asked for often, nor is one that lacks years', ({
    assert,
  }) => {
    const adverts = ['sql', 'kafka', 'helm'].map((slug) =>
      pair([asks(slug), asks('go', true, 9)], has)
    )
    assert.deepEqual(oftenAsked(adverts), { adverts: 3, skills: [] })
  })
})

test.group('Asked skills: what there is to do about a test', () => {
  const fresh = {
    offered: true,
    running: false,
    startFrom: null,
    validUntil: null,
    shown: false,
    results: [] as unknown[],
    questionCount: 10,
    minutes: 12,
  }
  const from = '2026-07-01T10:00:00.000Z'
  const passed = { ...fresh, results: [{}], validUntil: '2027-05-01', startFrom: '2027-04-01' }

  test('for a skill in the profile', ({ assert }) => {
    assert.deepEqual(testHint(fresh, true), { state: 'open', questions: 10, minutes: 12 })
    assert.deepEqual(testHint({ ...fresh, running: true }, true), { state: 'running' })
    // Not passed, and the wait is not over; then it is, or the pass has run out.
    assert.deepEqual(testHint({ ...fresh, results: [{}], startFrom: from }, true), {
      state: 'later',
      from,
    })
    assert.deepEqual(testHint({ ...fresh, results: [{}] }, true), { state: 'again' })
    assert.deepEqual(testHint(passed, true), { state: 'not_shown' })
    assert.isNull(testHint({ ...passed, shown: true }, true))
    // Switched off by the admins: a pass still counts, a new try is not possible.
    assert.isNull(testHint({ ...fresh, offered: false }, true))
    assert.deepEqual(testHint({ ...passed, offered: false }, true), { state: 'not_shown' })
  })

  test('for one that is not in it, only a pass is worth a word', ({ assert }) => {
    assert.isNull(testHint(fresh, false))
    assert.isNull(testHint({ ...fresh, results: [{}], startFrom: from }, false))
    for (const shown of [true, false]) {
      assert.deepEqual(testHint({ ...passed, shown }, false), { state: 'not_on_profile' })
    }
  })
})
