import { test } from '@japa/runner'
import { parseByteRange } from '#domain/byte_range'
import {
  INTERVIEW_ANSWER_MAX,
  INTERVIEW_TERMS,
  TERMS_WITH_RECORDING,
  agreedTerms,
} from '#domain/interview'
import {
  RECORDING_SECONDS_MAX,
  addToAnswer,
  outlivesQuestion,
  recordingProblem,
} from '#domain/recording'

const sound = { container: 'webm' as const, hasAudio: true, hasVideo: false, seconds: 20 }

test.group('Recordings: the rules', () => {
  test('sound only, and not for ever', ({ assert }) => {
    assert.isNull(recordingProblem(sound))
    assert.isNull(recordingProblem({ ...sound, seconds: RECORDING_SECONDS_MAX + 1 }))
    assert.include(
      recordingProblem({ ...sound, seconds: RECORDING_SECONDS_MAX + 30 })!,
      '3 minutes'
    )
    assert.include(recordingProblem({ ...sound, hasVideo: true })!, 'picture')
    assert.isNotNull(recordingProblem({ ...sound, hasAudio: false }))
    assert.isNotNull(recordingProblem(null))
  })

  test('only what was agreed to, written down and sent stays', ({ assert }) => {
    const all = { keep: true, transcribed: true, answered: true }
    assert.isTrue(outlivesQuestion(all))
    for (const missing of ['keep', 'transcribed', 'answered']) {
      assert.isFalse(outlivesQuestion({ ...all, [missing]: false }))
    }
  })

  test('what was said goes below what was typed', ({ assert }) => {
    assert.deepEqual(addToAnswer('', ' Hello. '), { text: 'Hello.', cut: false })
    assert.deepEqual(addToAnswer('Typed. \n', 'Said.'), { text: 'Typed.\n\nSaid.', cut: false })
    assert.deepEqual(addToAnswer('Typed.', ' '), { text: 'Typed.', cut: false })
    const long = addToAnswer('Typed.', 'a'.repeat(INTERVIEW_ANSWER_MAX))
    assert.isTrue(long.cut)
    assert.lengthOf(long.text, INTERVIEW_ANSWER_MAX)
    assert.isTrue(long.text.startsWith('Typed.'))
  })

  test('the page explains recordings', ({ assert }) => {
    assert.isAtLeast(INTERVIEW_TERMS, TERMS_WITH_RECORDING)
    assert.equal(agreedTerms(INTERVIEW_TERMS), INTERVIEW_TERMS)
    // A page from before the update, one from before versions, and nonsense.
    assert.equal(agreedTerms(2), 2)
    for (const sent of [undefined, null, 0, 1.5, '4', INTERVIEW_TERMS + 1]) {
      assert.equal(agreedTerms(sent), 1)
    }
  })
})

test.group('Parts of a file', () => {
  test('{header} of 100 bytes')
    .with([
      { header: 'bytes=0-', part: { start: 0, end: 99 } },
      { header: 'bytes=0-1', part: { start: 0, end: 1 } },
      { header: 'bytes=90-500', part: { start: 90, end: 99 } },
      { header: 'bytes=-10', part: { start: 90, end: 99 } },
      { header: 'bytes=-500', part: { start: 0, end: 99 } },
      { header: 'bytes=100-', part: 'bad' },
      { header: 'bytes=-0', part: 'bad' },
      { header: 'bytes=5-2', part: null },
      { header: 'bytes=0-1,5-6', part: null },
      { header: 'bytes=-', part: null },
      { header: 'lines=1-2', part: null },
      { header: '', part: null },
    ] as const)
    .run(({ assert }, { header, part }) => {
      assert.deepEqual(parseByteRange(header, 100), part)
    })
})
