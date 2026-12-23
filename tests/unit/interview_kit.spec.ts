import { test } from '@japa/runner'
import {
  LEVELS,
  RECOMMENDATIONS,
  beginBlock,
  draftToShow,
  emptyContent,
  kitFromGuide,
  kitProblem,
  mayRead,
  mayReplace,
  readQuestions,
  sendProblem,
  sideBySide,
  valueNow,
  wordsFor,
  type FormContent,
} from '#domain/interview_kit'

const topics = [{ title: 'APIs' }, { title: 'Reviews' }]
const complete: FormContent = {
  answers: [
    { level: 'clear', note: '' },
    { level: 'not_asked', note: '' },
  ],
  recommendation: 'rather_no',
  reason: 'Little of it was their own work.',
}

test.group('Interview kit: the topics', () => {
  test('a kit begins with the topics of a guide', ({ assert }) => {
    assert.deepEqual(kitFromGuide([{ title: 'APIs', lookFor: 'Numbers' }]), [
      { title: 'APIs', lookFor: 'Numbers', questions: [] },
    ])
  })

  test('questions are typed one per line', ({ assert }) => {
    assert.deepEqual(readQuestions(' What broke? \n\n  Why?\r\n'), ['What broke?', 'Why?'])
    assert.deepEqual(readQuestions('  \n '), [])
  })

  test('two topics with the same name are refused', ({ assert }) => {
    assert.isNull(kitProblem(topics))
    assert.include(kitProblem([{ title: 'Code review' }, { title: ' code  Review: ' }])!, 'two')
    // Punctuation inside a name can be the whole difference.
    assert.isNull(kitProblem([{ title: 'C#' }, { title: 'C++' }, { title: 'C' }]))
  })
})

test.group('Interview kit: who may read', () => {
  test('only somebody who has sent a form or gave up writing one', ({ assert }) => {
    assert.isFalse(mayRead({ own: 'none', reads: false }))
    assert.isFalse(mayRead({ own: 'draft', reads: false }))
    assert.isTrue(mayRead({ own: 'sent', reads: false }))
    assert.isTrue(mayRead({ own: 'none', reads: true }))
  })

  test('whoever reads cannot begin a form', ({ assert }) => {
    const free = { erased: false, reads: false, active: true, hasKit: true }
    assert.isNull(beginBlock(free))
    assert.equal(beginBlock({ ...free, reads: true }), 'reads')
    assert.equal(beginBlock({ ...free, active: false }), 'closed')
    assert.equal(beginBlock({ ...free, hasKit: false }), 'no_kit')
    assert.equal(beginBlock({ erased: true, reads: true, active: false, hasKit: false }), 'erased')
  })
})

test.group('Interview kit: a form', () => {
  test('an empty form opens nothing', ({ assert }) => {
    assert.isNull(sendProblem(topics, complete))
    assert.include(sendProblem(topics, emptyContent(2))!, 'APIs, Reviews')
    const silent = complete.answers.map(() => ({ level: 'not_asked' as const, note: '' }))
    assert.include(sendProblem(topics, { ...complete, answers: silent })!, 'at least one topic')
    assert.include(sendProblem(topics, { ...complete, recommendation: null })!, 'recommend')
    for (const reason of ['', '  ', '...', '1']) {
      assert.include(sendProblem(topics, { ...complete, reason })!, 'few words')
    }
  })

  test('everything is said in words', ({ assert }) => {
    for (const words of [...Object.values(LEVELS), ...Object.values(RECOMMENDATIONS)]) {
      assert.notMatch(words, /\d/)
    }
    assert.equal(wordsFor(0, 'partly'), 'Only partly shown')
    assert.equal(wordsFor(null, 'no'), 'Do not go on')
  })

  test('the last correction is what is said now', ({ assert }) => {
    assert.equal(valueNow('partly', []), 'partly')
    assert.equal(valueNow('partly', [{ value: 'clear' }, { value: 'mostly' }]), 'mostly')
  })
})

test.group('Interview kit: two pages with one draft', () => {
  const stored = { version: 4, savedFrom: 'tab-a' }

  test('a save goes on from what its page knows', ({ assert }) => {
    assert.isTrue(mayReplace(stored, { base: 4, version: 5, tab: 'tab-b' }))
    assert.isFalse(mayReplace(stored, { base: 3, version: 5, tab: 'tab-b' }))
    // Its own save arrived, only the answer did not.
    assert.isTrue(mayReplace(stored, { base: 3, version: 5, tab: 'tab-a' }))
    // An old request of the same page that was on its way for long.
    assert.isFalse(mayReplace(stored, { base: 3, version: 4, tab: 'tab-a' }))
  })

  test('what the browser kept comes back, unless both were changed', ({ assert }) => {
    assert.equal(draftToShow(stored, null), 'stored')
    assert.equal(draftToShow(stored, { base: 4, tab: 'tab-b' }), 'kept')
    assert.equal(draftToShow(stored, { base: 2, tab: 'tab-a' }), 'kept')
    assert.equal(draftToShow(stored, { base: 2, tab: 'tab-b' }), 'ask')
  })
})

test.group('Interview kit: side by side', () => {
  const titles = (...names: string[]) => names.map((title) => ({ title }))

  test('topics meet by name, and the rest stands alone', ({ assert }) => {
    const rows = sideBySide(titles('Teamwork', 'APIs.'), [
      titles('APIs', 'Reviews'),
      titles('reviews', 'Databases'),
    ])
    assert.deepEqual(rows, [
      { title: 'APIs', suggested: 1, inForms: [0, null] },
      { title: 'Reviews', suggested: null, inForms: [1, 0] },
      { title: 'Databases', suggested: null, inForms: [null, 1] },
      { title: 'Teamwork', suggested: 0, inForms: [null, null] },
    ])
  })

  test('two of the same name stay two', ({ assert }) => {
    const rows = sideBySide(titles('APIs', 'APIs'), [titles('APIs')])
    assert.deepEqual(
      rows.map(({ suggested, inForms }) => [suggested, inForms[0]]),
      [
        [0, 0],
        [1, null],
      ]
    )
    assert.deepEqual(sideBySide([], []), [])
  })
})
