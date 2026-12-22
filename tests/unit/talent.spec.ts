import { test } from '@japa/runner'
import { guessCountry } from '#domain/countries'
import {
  companyVisibility,
  formatExperience,
  formatYears,
  isWithheldSkill,
  publicCandidate,
  switchOnProblem,
  talentCard,
  talentSearchText,
  type TalentSource,
} from '#domain/talent'
import { parseTalentSearch, talentSearchQuery } from '#domain/talent_search'

const now = new Date('2026-12-22T12:00:00Z')

/** Every field that must stay out has a word of its own. */
const source: TalentSource = {
  publicId: 'public-id',
  fullName: 'Casey Secretname',
  phone: '+31 6 1234 5678',
  location: '12 Secretstreet, Secretcity, Netherlands',
  headline: 'Backend developer at Secretfirm',
  summary: 'I am Casey. Based in Secretcity, Netherlands. Write to me@secretmail.com.',
  country: 'NL',
  showEmployers: false,
  showInterviews: false,
  generalInterviews: ['backend'],
  profile: {
    skills: [
      {
        id: 901,
        tagId: 902,
        slug: 'secretslug',
        name: 'TypeScript',
        level: 4,
        years: 6,
        source: 'cv',
      },
      {
        id: 903,
        tagId: 904,
        slug: 'x',
        name: 'casey secretname',
        level: null,
        years: null,
        source: 'manual',
      },
    ],
    experiences: [
      {
        id: 905,
        title: 'Developer',
        company: 'Secretfirm B.V.',
        location: 'Secretplace',
        startMonth: '2020-03',
        endMonth: null,
        description: 'The API of Secretfirm. Ask 06 12345678.',
        source: 'cv',
      },
    ],
    educations: [
      {
        id: 906,
        school: 'Secretschool',
        degree: 'Secretdegree',
        field: 'Secretfield',
        startYear: 1901,
        endYear: 1905,
        source: 'manual',
      },
    ],
  },
}

test.group('publicCandidate', () => {
  test('is exactly this and nothing else', ({ assert }) => {
    // Adding a field to the talent pool has to change this test. Before you
    // do: a company reads it before the candidate has said yes, so it also
    // belongs in the preview's text and on the privacy page.
    assert.deepEqual(publicCandidate(source, now), {
      id: 'public-id',
      headline: 'Backend developer at [removed]',
      summary: 'I am [removed]. Based in [removed], Netherlands. Write to [removed].',
      country: 'Netherlands',
      experienceYears: 6,
      skills: [{ name: 'TypeScript', level: 4, years: 6 }],
      experiences: [
        {
          title: 'Developer',
          company: null,
          startYear: 2020,
          endYear: null,
          description: 'The API of [removed]. Ask [removed].',
        },
      ],
      generalInterviews: [],
    })
    assert.deepEqual(talentCard(source, now), {
      id: 'public-id',
      headline: 'Backend developer at [removed]',
      country: 'Netherlands',
      experienceYears: 6,
      skills: [{ name: 'TypeScript', level: 4, years: 6 }],
      moreSkills: 0,
      experiences: [{ title: 'Developer', company: null, startYear: 2020, endYear: null }],
    })
  })

  test('a passed skill test shows, without its month', ({ assert }) => {
    const [skill] = source.profile.skills
    const passed = {
      ...source,
      profile: { ...source.profile, skills: [{ ...skill, testPassed: '2026-05' }] },
    }
    assert.deepEqual(publicCandidate(passed, now).skills, [
      { name: 'TypeScript', level: 4, years: 6, testPassed: true },
    ])
  })

  test('a field added to the source does not slip through', ({ assert }) => {
    const deep = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(deep)
      if (!value || typeof value !== 'object') return value
      const copy = Object.entries(value).map(([key, inner]) => [key, deep(inner)])
      return Object.fromEntries([...copy, ['leak', 'secretleak']])
    }
    const out = JSON.stringify([
      publicCandidate(deep(source) as TalentSource, now),
      talentCard(deep(source) as TalentSource, now),
    ])
    assert.notMatch(out, /secret/i)
    assert.notMatch(out, /90\d|190\d/)
  })

  test('employers are named only when the candidate wants it', ({ assert }) => {
    const shown = publicCandidate({ ...source, showEmployers: true }, now)
    assert.equal(shown.experiences[0].company, 'Secretfirm B.V.')
    assert.equal(shown.headline, 'Backend developer at Secretfirm')

    const own = structuredClone(source)
    own.showEmployers = true
    own.profile.experiences[0].company = 'Casey Secretname Consulting'
    assert.equal(publicCandidate(own, now).experiences[0].company, '[removed] Consulting')
  })

  test('a general interview is mentioned only when the candidate wants it, and only by field', ({
    assert,
  }) => {
    const shown = publicCandidate({ ...source, showInterviews: true }, now)
    assert.deepEqual(shown.generalInterviews, ['Backend development'])
    assert.deepEqual({ ...shown, generalInterviews: [] }, publicCandidate(source, now))
    assert.notProperty(talentCard({ ...source, showInterviews: true }, now), 'generalInterviews')
  })

  test('the search finds what is shown and not what is hidden', ({ assert }) => {
    const text = talentSearchText(publicCandidate(source, now))
    assert.include(text, 'TypeScript')
    assert.include(text, 'Backend developer')
    assert.notMatch(text, /secret|casey|removed/i)
    assert.isTrue(isWithheldSkill('casey secretname', source))
    assert.isFalse(isWithheldSkill('TypeScript', source))
  })

  test('an empty profile', ({ assert }) => {
    const empty = { skills: [], experiences: [], educations: [] }
    const blank = { ...source, headline: ' ', summary: null, country: null, profile: empty }
    assert.include(publicCandidate(blank, now), {
      headline: null,
      summary: null,
      country: null,
      experienceYears: null,
    })
    assert.match(switchOnProblem({ emailVerified: true, profile: empty })!, /at least one skill/)
    assert.match(switchOnProblem({ emailVerified: false, profile: source.profile })!, /Confirm/)
    assert.isNull(switchOnProblem({ emailVerified: true, profile: source.profile }))
  })
})

test('hidden companies: the experience by default, then what the candidate chose', ({ assert }) => {
  const jobs = [
    { company: 'Acme GmbH' },
    { company: 'ACME' },
    { company: 'Self-employed' },
    { company: 'Nordwind' },
  ]
  const choices = [
    { name: 'Nordwind', key: 'nordwind', hidden: false },
    { name: 'Rival', key: 'rival', hidden: true },
    { name: 'Gone', key: 'gone', hidden: false },
  ]
  assert.deepEqual(companyVisibility(jobs, choices), [
    { name: 'Acme GmbH', key: 'acme', hidden: true, worked: true },
    { name: 'Nordwind', key: 'nordwind', hidden: false, worked: true },
    { name: 'Rival', key: 'rival', hidden: true, worked: false },
  ])
})

test('wording of years', ({ assert }) => {
  assert.equal(formatYears({ startYear: 2019, endYear: 2022 }), '2019 to 2022')
  assert.equal(formatYears({ startYear: 2019, endYear: 2019 }), '2019')
  assert.equal(formatYears({ startYear: 2019, endYear: null }), '2019 to now')
  assert.equal(formatExperience(0), 'less than a year of experience')
  assert.equal(formatExperience(1), '1 year of experience')
  assert.equal(formatExperience(null), '')
})

test('a country is guessed from the end of a location', ({ assert }) => {
  assert.equal(guessCountry('Utrecht, The Netherlands'), 'NL')
  assert.equal(guessCountry('London, UK'), 'GB')
  assert.equal(guessCountry('Romania'), 'RO')
  assert.isNull(guessCountry('Utrecht'))
  assert.isNull(guessCountry(null))
})

test.group('parseTalentSearch', () => {
  test('keeps what makes sense and drops the rest', ({ assert }) => {
    assert.deepEqual(
      parseTalentSearch({
        q: '  data   engineer ',
        skills: 'C++, c++,PostgreSQL,+++, ',
        years: '3',
        country: 'nl',
        page: '2',
        other: 'x',
      }),
      { q: 'data engineer', skills: ['C++', 'PostgreSQL'], years: 3, country: 'NL', page: 2 }
    )
    const nothing = { q: '', skills: [], years: null, country: null, page: 1 }
    assert.deepEqual(parseTalentSearch({}), nothing)
    assert.deepEqual(
      parseTalentSearch({ q: ['a'], skills: { a: 1 }, years: '3', country: 'ZZ', page: '-1' }),
      nothing
    )
  })

  test('the query string reads back the same', ({ assert }) => {
    const query = 'q=api+design&skills=C%2B%2B%2CGo&years=2&country=NL&page=3'
    const search = parseTalentSearch(Object.fromEntries(new URLSearchParams(query)))
    assert.equal(talentSearchQuery(search), query)
    assert.equal(talentSearchQuery(parseTalentSearch({})), '')
  })
})
