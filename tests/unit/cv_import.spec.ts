import { test } from '@japa/runner'
import {
  reviewSuggestions,
  type CvSuggestions,
  type SuggestedJob,
  type SuggestedStudy,
} from '#domain/cv_import'
import type { ProfileExperience, StructuredProfile } from '#domain/profile'
import { tagSlug } from '#domain/slug'

const suggestions = (some: Partial<CvSuggestions> = {}): CvSuggestions => ({
  headline: null,
  location: null,
  summary: null,
  skills: [],
  experiences: [],
  educations: [],
  invented: 0,
  ...some,
})
const profile = (some: Partial<Parameters<typeof reviewSuggestions>[1]> = {}) => ({
  headline: null,
  location: null,
  summary: null,
  skills: [],
  experiences: [],
  educations: [],
  ...some,
})
const skill = (name: string, level: any = null, years: number | null = null) => ({
  id: 1,
  tagId: 1,
  slug: tagSlug(name),
  name,
  level,
  years,
  source: 'manual' as const,
})
const suggestedJob: SuggestedJob = {
  title: 'Platform Engineer',
  company: 'Copperfield Payments',
  location: 'Leeds',
  startMonth: '2021-03',
  endMonth: null,
  description: 'Kubernetes.',
  notes: [],
}
const job = (some: Partial<ProfileExperience> = {}): ProfileExperience => ({
  id: 7,
  title: 'Platform Engineer',
  company: 'Copperfield Payments',
  location: 'Leeds',
  startMonth: '2021-03',
  endMonth: null,
  description: 'Kubernetes.',
  source: 'manual',
  ...some,
})
const suggestedStudy: SuggestedStudy = {
  school: 'University of York',
  degree: 'BSc',
  field: 'Computer Science',
  startYear: 2012,
  endYear: 2015,
  notes: [],
}

test.group('Suggestions next to the profile', () => {
  test('everything is new and ticked on an empty profile', ({ assert }) => {
    const review = reviewSuggestions(
      suggestions({
        headline: 'Engineer',
        skills: [{ name: 'Go', level: null, years: null }],
        experiences: [suggestedJob],
        educations: [suggestedStudy],
      }),
      profile()
    )
    assert.isTrue(review.basics[0].ticked)
    for (const item of [...review.skills, ...review.experiences, ...review.educations]) {
      assert.isTrue(item.ticked)
      assert.isNull(item.current)
    }
  })

  test('what is there already is only named', ({ assert }) => {
    const review = reviewSuggestions(
      suggestions({
        headline: 'engineer',
        skills: [{ name: 'postgresql', level: null, years: null }],
        experiences: [{ ...suggestedJob, company: 'Copperfield Payments Ltd.' }],
        educations: [suggestedStudy],
      }),
      profile({
        headline: 'Engineer',
        skills: [skill('PostgreSQL', 3, 6)],
        experiences: [job({ description: 'In other words.' })],
        educations: [{ id: 3, source: 'cv', ...suggestedStudy }],
      } as Partial<StructuredProfile>)
    )
    assert.lengthOf(review.basics, 0)
    assert.lengthOf(review.skills, 0)
    assert.lengthOf(review.experiences, 0)
    assert.lengthOf(review.educations, 0)
    assert.deepEqual(review.known, [
      'PostgreSQL',
      'Platform Engineer at Copperfield Payments',
      'University of York',
    ])
  })

  test('filling a gap is ticked, replacing something is not', ({ assert }) => {
    const [filled] = reviewSuggestions(
      suggestions({ skills: [{ name: 'Go', level: null, years: 5 }] }),
      profile({ skills: [skill('Go', 3)] })
    ).skills
    assert.isTrue(filled.ticked)
    assert.deepEqual(filled.values, { name: 'Go', level: 3, years: 5 })

    const [replaced] = reviewSuggestions(
      suggestions({ skills: [{ name: 'Go', level: null, years: 5 }] }),
      profile({ skills: [skill('Go', 3, 2)] })
    ).skills
    assert.isFalse(replaced.ticked)

    const [headline] = reviewSuggestions(
      suggestions({ headline: 'Engineer' }),
      profile({ headline: 'Something I wrote' })
    ).basics
    assert.isFalse(headline.ticked)
  })

  test('the end of a job is a change, not a gap', ({ assert }) => {
    const [item] = reviewSuggestions(
      suggestions({ experiences: [{ ...suggestedJob, endMonth: '2023-06' }] }),
      profile({ experiences: [job()] })
    ).experiences
    assert.equal(item.current?.id, 7)
    assert.isFalse(item.ticked)
  })

  test('the same job is recognised by its start or its title', ({ assert }) => {
    const matched = (suggested: Partial<SuggestedJob>, existing: Partial<ProfileExperience>) =>
      reviewSuggestions(
        suggestions({ experiences: [{ ...suggestedJob, ...suggested }] }),
        profile({ experiences: [job(existing)] })
      ).experiences.every((item) => item.current !== null)
    assert.isTrue(matched({}, { title: 'Boss' }))
    assert.isTrue(matched({}, { startMonth: '2021-05' }))
    assert.isTrue(matched({ startMonth: '2021-01', notes: ['only_years'] }, { title: 'Boss' }))
    assert.isFalse(matched({}, { company: 'Northgate' }))
    assert.isFalse(matched({}, { title: 'Intern', startMonth: '2015-01', endMonth: '2015-06' }))
    // Came back years later.
    assert.isFalse(matched({}, { startMonth: '2015-01', endMonth: '2016-01' }))
  })

  test('years alone do not change the months of a job', ({ assert }) => {
    const review = reviewSuggestions(
      suggestions({
        experiences: [
          { ...suggestedJob, startMonth: '2021-01', endMonth: '2023-12', notes: ['only_years'] },
        ],
      }),
      profile({ experiences: [job({ endMonth: '2023-06' })] })
    )
    assert.lengthOf(review.experiences, 0)
  })

  test('two jobs at one company stay two', ({ assert }) => {
    const review = reviewSuggestions(
      suggestions({
        experiences: [
          suggestedJob,
          { ...suggestedJob, title: 'Intern', startMonth: '2018-01', endMonth: '2018-06' },
        ],
      }),
      profile({ experiences: [job()] })
    )
    assert.lengthOf(review.experiences, 1)
    assert.isNull(review.experiences[0].current)
  })

  test('unclear entries are not ticked', ({ assert }) => {
    const ticked = (notes: SuggestedJob['notes']) =>
      reviewSuggestions(suggestions({ experiences: [{ ...suggestedJob, notes }] }), profile())
        .experiences[0].ticked
    assert.isTrue(ticked(['only_years']))
    for (const note of ['not_in_cv', 'incomplete', 'no_start', 'no_end'] as const) {
      assert.isFalse(ticked([note]))
    }
  })
})
