import { test } from '@japa/runner'
import {
  closeness,
  estimateTokens,
  rankForCandidate,
  scaleOf,
  similarityOf,
  wantsExactWords,
} from '#domain/meaning'
import { MEANING_SAMPLES, SAMPLE_TEXTS, scalesFrom } from '#domain/meaning_samples'
import { MEANING_TEXT_MAX, advertText, profileText, searchText } from '#domain/meaning_text'
import type { TalentSource } from '#domain/talent'
import { FAKE_DIMENSIONS, fakeEmbedding } from '#services/llm/fake_embeddings'

/** Every field that must not go to a model has a word of its own. */
const source: TalentSource = {
  publicId: 'secret-id',
  fullName: 'Casey Secretname',
  phone: '+31 6 1234 5678',
  location: 'Secretcity, Netherlands',
  headline: 'Backend developer at Secretfirm',
  summary: 'Secretsummary: I like quiet mornings.',
  country: 'NL',
  // Even who shows them to companies does not send them to a model.
  showEmployers: true,
  showInterviews: true,
  generalInterviews: ['backend'],
  profile: {
    skills: [
      {
        id: 901,
        tagId: 902,
        slug: 'secretslug',
        name: 'TypeScript',
        level: 4,
        years: 96,
        source: 'cv',
      },
      {
        id: 903,
        tagId: 904,
        slug: 'x',
        name: 'Casey Secretname',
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
        startMonth: '1987-03',
        endMonth: '1991-04',
        description:
          'Built the payments API of Secretfirm in Secretcity.\nDate of birth: 1 May 1960\nMail me@secretmail.com or 06 12345678.',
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

test.group('Meaning: what a model gets to read', () => {
  test('of a profile only the work, without anything about the person', ({ assert }) => {
    const text = profileText(source)
    assert.include(text, 'Backend developer')
    assert.include(text, 'TypeScript')
    assert.include(text, 'payments API')
    assert.notMatch(text, /secret|casey|netherlands|removed/i)
    assert.notMatch(text, /\d/)
  })

  test('the settings of the talent pool and the years of a skill change nothing', ({ assert }) => {
    const other = structuredClone(source)
    Object.assign(other, { showEmployers: false, showInterviews: false, country: null })
    other.profile.skills[0].years = 1
    other.profile.skills[0].level = 1
    other.profile.skills.reverse()
    assert.equal(profileText(other), profileText(source))
  })

  test('an empty profile has no text', ({ assert }) => {
    const nobody = { ...source, headline: null, profile: { ...source.profile } }
    nobody.profile = { skills: [], experiences: [], educations: source.profile.educations }
    assert.equal(profileText(nobody), '')
    // What is left when everything was taken out is not a text either.
    assert.equal(profileText({ ...nobody, headline: '--- 06 12345678 ---' }), '')
  })

  test('of an advert the work, without contact details and formatting', ({ assert }) => {
    const text = advertText({
      title: 'Backend Developer',
      skills: ['Go', 'Kafka'],
      description:
        '## Your work\n\n**Build** APIs. Write to jobs@secretmail.com or +49 170 1234567.',
    })
    assert.include(text, 'Backend Developer\nGo, Kafka\n')
    assert.include(text, 'Build APIs.')
    assert.notMatch(text, /secret|\*|#|1234567/)
  })

  test('texts are cut', ({ assert }) => {
    const long = advertText({ title: 'A', skills: [], description: 'word '.repeat(5000) })
    assert.isAtMost(long.length, MEANING_TEXT_MAX)
    assert.isAbove(long.length, MEANING_TEXT_MAX - 100)
  })

  test('of a search the words', ({ assert }) => {
    assert.equal(searchText('  built   payment systems '), 'built payment systems')
    assert.equal(searchText('casey@secretmail.com'), '')
    assert.equal(searchText('+31 6 1234 5678'), '')
    assert.equal(searchText('C'), '')
  })

  test('quotes and a minus ask for exact words')
    .with([
      ['"backend developer"', true],
      ['java -script', true],
      ['-java', true],
      ['front-end developer', false],
      ['payment systems', false],
    ] as const)
    .run(({ assert }, [query, expected]) => {
      assert.equal(wantsExactWords(query), expected)
    })
})

test.group('Meaning: the scale of a model', () => {
  test('the floor is above the noise', ({ assert }) => {
    // Many models find everything somewhat alike.
    const scale = scaleOf([0.8, 0.9], [0.5, 0.5, 0.6, 0.5])!
    assert.closeTo(scale.good, 0.85, 1e-9)
    assert.isAbove(scale.floor, 0.6)
    assert.isBelow(scale.floor, 0.85)
    // A few unrelated pairs that are close raise it.
    const noisy = scaleOf([0.8, 0.9], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.78, 0.78])!
    assert.closeTo(noisy.floor, 0.78, 1e-9)
  })

  test('a model that cannot tell texts apart has none', ({ assert }) => {
    assert.isNull(scaleOf([0.9, 0.9], [0.9, 0.9]))
    assert.isNull(scaleOf([0.4], [0.6]))
    assert.isNull(scaleOf([Number.NaN], [0.1]))
    assert.isNull(scalesFrom(SAMPLE_TEXTS.map(() => [1, 0])))
  })

  test('closeness goes from the floor to a good match', ({ assert }) => {
    const scale = { floor: 0.6, good: 0.8 }
    assert.isNull(closeness(null, scale))
    assert.isNull(closeness(0.59, scale))
    assert.isNull(closeness(Number.NaN, scale))
    assert.equal(closeness(0.6, scale), 0)
    assert.closeTo(closeness(0.7, scale)!, 0.5, 1e-9)
    assert.equal(closeness(0.95, scale), 1)
  })

  test('the canned vectors are always the same and good enough for a scale', ({ assert }) => {
    assert.lengthOf(SAMPLE_TEXTS, MEANING_SAMPLES.length * 3)
    const unit = (text: string) => {
      const vector = fakeEmbedding(text)
      return vector.map((value) => value / Math.hypot(...vector))
    }
    assert.lengthOf(fakeEmbedding(''), FAKE_DIMENSIONS)
    assert.deepEqual(fakeEmbedding('Backend for a bank'), fakeEmbedding('Backend for a bank'))

    const scales = scalesFrom(SAMPLE_TEXTS.map(unit))!
    const near = similarityOf(unit('built payment systems'), unit('Fintech backend, ledger'))
    const far = similarityOf(unit('built payment systems'), unit('Nurse on a hospital ward'))
    assert.isNotNull(closeness(near, scales.search))
    assert.isNull(closeness(far, scales.search))
  })
})

test.group('Meaning: the order for a candidate', () => {
  const entry = (name: string, score: number | null, close: number | null) => ({
    name,
    match: score === null ? { known: false } : { known: true, score },
    closeness: close,
  })
  const names = (entries: Array<{ name: string }>) => entries.map(({ name }) => name).join(' ')

  test('without any meaning it is the order of the scores', ({ assert }) => {
    const entries = [entry('b', 60, null), entry('a', 90, null), entry('c', 60, null)]
    assert.equal(names(rankForCandidate(entries)), 'a b c')
  })

  test('close ones go up, but not above a much better match', ({ assert }) => {
    const entries = [
      entry('far', 60, null),
      entry('best', 90, null),
      entry('close', 50, 1),
      entry('meaning', null, 0.5),
    ]
    assert.equal(names(rankForCandidate(entries)), 'best close far meaning')
  })

  test('tokens are estimated rather too high', ({ assert }) => {
    assert.equal(estimateTokens(0), 0)
    assert.equal(estimateTokens(3001), 1001)
  })
})
