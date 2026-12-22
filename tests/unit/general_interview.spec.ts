import { test } from '@japa/runner'
import {
  GENERAL_FIELDS,
  counts,
  generalBrief,
  isFree,
  isGeneralField,
  isValid,
  retakeFrom,
  shownToTeam,
  validUntil,
} from '#domain/general_interview'
import { DEFAULT_GENERAL_GUIDES } from '#domain/general_guides'
import {
  INTERVIEW_TERMS,
  INTERVIEW_TOPICS,
  TERMS_WITH_GENERAL,
  agreedTerms,
  guideProblem,
} from '#domain/interview'

const at = (iso: string) => new Date(iso)

test.group('General interviews: how long', () => {
  test('{from} is valid until {until}')
    .with([
      { from: '2026-03-10T09:30:00Z', until: '2026-09-10T09:30:00.000Z' },
      { from: '2026-08-31T09:30:00Z', until: '2027-02-28T09:30:00.000Z' },
      { from: '2027-08-31T00:00:00Z', until: '2028-02-29T00:00:00.000Z' },
    ])
    .run(({ assert }, { from, until }) => {
      assert.equal(validUntil(at(from)).toISOString(), until)
      assert.isTrue(isValid(at(from), new Date(at(until).getTime() - 1)))
      assert.isFalse(isValid(at(from), at(until)))
    })

  test('one attempt a month, from start to start', ({ assert }) => {
    assert.isNull(retakeFrom(null, at('2026-03-10T00:00:00Z')))
    const started = at('2026-01-31T12:00:00Z')
    assert.equal(
      retakeFrom(started, at('2026-02-28T11:59:59Z'))!.toISOString(),
      '2026-02-28T12:00:00.000Z'
    )
    assert.isNull(retakeFrom(started, at('2026-02-28T12:00:00Z')))
  })
})

test.group('General interviews: which attempt', () => {
  test('counts when it ended by itself with something in it', ({ assert }) => {
    const done = { status: 'finished', endReason: 'complete', answers: 4 } as const
    assert.isTrue(counts(done))
    assert.isTrue(counts({ ...done, endReason: 'time', answers: 1 }))
    assert.isFalse(counts({ ...done, endReason: 'time', answers: 0 }))
    assert.isFalse(counts({ ...done, endReason: 'abandoned' }))
    assert.isFalse(counts({ ...done, endReason: 'technical' }))
    assert.isFalse(counts({ ...done, status: 'active', endReason: null }))
  })

  test('the month is not used up by what the app did wrong', ({ assert }) => {
    assert.isTrue(isFree({ endReason: 'technical', questions: 5 }))
    assert.isTrue(isFree({ endReason: 'abandoned', questions: 0 }))
    assert.isFalse(isFree({ endReason: 'abandoned', questions: 1 }))
    assert.isFalse(isFree({ endReason: 'complete', questions: 5 }))
  })
})

test('a team sees it while the application is open, and later only what was there by then', ({
  assert,
}) => {
  const finishedAt = at('2026-05-01T00:00:00Z')
  const open = { finishedAt, status: 'reviewing', closedAt: null, onHold: false } as const
  assert.isTrue(shownToTeam(open))
  assert.isFalse(shownToTeam({ ...open, onHold: true }))
  for (const status of ['hired', 'rejected', 'withdrawn'] as const) {
    assert.isTrue(shownToTeam({ ...open, status, closedAt: at('2026-05-02T00:00:00Z') }))
    assert.isFalse(shownToTeam({ ...open, status, closedAt: at('2026-04-30T00:00:00Z') }))
    // Not known: rather nothing than something new.
    assert.isFalse(shownToTeam({ ...open, status, closedAt: null }))
  }
})

test('every field has a guide an admin can save as it is', ({ assert }) => {
  for (const field of GENERAL_FIELDS) {
    const guide = DEFAULT_GENERAL_GUIDES[field]
    assert.isNull(guideProblem(guide))
    assert.isAtLeast(guide.topics.length, INTERVIEW_TOPICS.min)
    assert.isAtMost(guide.topics.length, INTERVIEW_TOPICS.max)
    for (const { title, lookFor } of guide.topics) {
      assert.isAtMost(title.length, 160)
      // It is about nothing a model is told: a candidate could ask for it.
      assert.notInclude(generalBrief(field).description, lookFor!)
    }
  }
  assert.isTrue(isGeneralField('backend'))
  assert.isFalse(isGeneralField('toString'))
})

test('an explanation counts as the one that was on the page', ({ assert }) => {
  assert.equal(agreedTerms(INTERVIEW_TERMS), INTERVIEW_TERMS)
  assert.equal(agreedTerms(2), 2)
  for (const sent of [undefined, null, 0, -1, 1.5, INTERVIEW_TERMS + 1, String(INTERVIEW_TERMS)]) {
    assert.equal(agreedTerms(sent), 1)
  }
  assert.isAtMost(TERMS_WITH_GENERAL, INTERVIEW_TERMS)
})
