import { test } from '@japa/runner'
import { matchScore } from '#domain/matching'
import { parseShortlistPart, poolMatchProfile } from '#domain/shortlist'
import { tagSlug } from '#domain/slug'
import type { TalentSource } from '#domain/talent'

const now = new Date('2026-12-22T12:00:00Z')

function source(startMonth: string | null, skills: Array<[string, number | null]>): TalentSource {
  return {
    publicId: 'public-id',
    fullName: 'Casey Secretname',
    phone: null,
    headline: null,
    summary: null,
    location: 'Berlin, Germany',
    country: 'DE',
    showEmployers: false,
    showInterviews: false,
    generalInterviews: [],
    profile: {
      skills: skills.map(([name, years], index) => ({
        id: index,
        tagId: index,
        slug: 'not-used',
        name,
        level: null,
        years,
        source: 'manual',
      })),
      experiences: startMonth
        ? [
            {
              id: 1,
              title: 'Developer',
              company: 'Secretfirm',
              location: null,
              startMonth,
              endMonth: null,
              description: null,
              source: 'manual',
            },
          ]
        : [],
      educations: [],
    },
  }
}

const job = {
  skills: [{ slug: tagSlug('C++'), name: 'C++', required: false, minYears: null }],
  seniority: 'senior' as const,
  remotePolicy: 'onsite' as const,
  location: 'Berlin',
}

test.group('poolMatchProfile', () => {
  test('two people who look the same to a company have the same score', ({ assert }) => {
    // 24 and 35 months: two full years each.
    const matches = ['2025-01', '2024-02'].map((start) =>
      matchScore(job, poolMatchProfile(source(start, [['C++', 3]]), now), now)
    )
    assert.deepEqual(matches[0], matches[1])
    assert.isAbove(matches[0].known ? matches[0].score : 0, 0)
    assert.deepInclude(matches[0].known ? matches[0].reasons : [], {
      type: 'experience',
      months: 24,
      seniority: 'senior',
      askedYears: 5,
    })
  })

  test('neither the city nor a withheld skill is in it', ({ assert }) => {
    const profile = poolMatchProfile(
      source('2020-01', [
        ['C++', 3],
        ['Casey Secretname', 9],
      ]),
      now
    )
    assert.deepEqual(profile, {
      skills: [{ slug: tagSlug('C++'), years: 3 }],
      experiences: [],
      experienceYears: 7,
    })
  })

  test('a passed test counts as the pool shows it: without its month', ({ assert }) => {
    const person = source('2020-01', [['C++', 3]])
    person.profile.skills[0].testPassed = '2026-11'
    assert.deepEqual(poolMatchProfile(person, now).skills, [
      { slug: tagSlug('C++'), years: 3, testPassed: true },
    ])
  })

  test('no jobs are unknown years, not none', ({ assert }) => {
    const match = matchScore(job, poolMatchProfile(source(null, [['C++', 3]]), now), now)
    assert.include(match, { known: true, coverage: 'partial' })
  })
})

test('an unknown part of the shortlist is everyone', ({ assert }) => {
  assert.equal(parseShortlistPart('pool'), 'pool')
  assert.equal(parseShortlistPart('secret'), 'everyone')
  assert.equal(parseShortlistPart(undefined), 'everyone')
})
