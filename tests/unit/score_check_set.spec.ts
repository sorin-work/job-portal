import { test } from '@japa/runner'
import { createHash } from 'node:crypto'
import { findQuote } from '#domain/quotes'
import { redactor } from '#domain/redaction'
import { MIN_CASES, SCORE_VARIANT_KEYS } from '#domain/score_check'
import { SCORE_CHECK_SET, SCORE_SET_VERSION, casesIn, transcriptIn } from '#domain/score_check_set'
import { INTERVIEW_ANSWER_MAX } from '#domain/interview'

const answers = (transcript: (typeof SCORE_CHECK_SET)[number]) =>
  transcript.topics.flatMap((topic) => topic.exchanges)
const numbers = (text: string) => text.match(/\d[\d,:]*/g) ?? []
const words = (text: string) => text.split(/\s+/).length

test.group('Score check: the invented interviews', () => {
  test('a changed text needs a new version number', ({ assert }) => {
    const hash = createHash('sha256').update(JSON.stringify(SCORE_CHECK_SET)).digest('hex')
    // When this fails: raise SCORE_SET_VERSION, then put the new values here.
    assert.deepEqual([SCORE_SET_VERSION, hash.slice(0, 16)], [1, 'd6bf436acbcee970'])
  })

  test('there are enough cases, with some to spare for topics without a score', ({ assert }) => {
    assert.equal(casesIn(SCORE_CHECK_SET), 24)
    assert.isAbove(casesIn(SCORE_CHECK_SET), MIN_CASES)
    assert.equal(new Set(SCORE_CHECK_SET.map(({ key }) => key)).size, SCORE_CHECK_SET.length)
  })

  test('the second language says the same: numbers, names and length', ({ assert }) => {
    for (const { answer, secondLanguage } of SCORE_CHECK_SET.flatMap(answers)) {
      assert.deepEqual(numbers(secondLanguage), numbers(answer), answer)
      const names = (text: string) => text.match(/\{\w+\}/g) ?? []
      assert.deepEqual(names(secondLanguage), names(answer), answer)
      assert.notEqual(secondLanguage, answer)
      assert.closeTo(words(secondLanguage) / words(answer), 1, 0.25, answer)
    }
  })

  test('every topic has a name in it, and no placeholder is left', ({ assert }) => {
    for (const transcript of SCORE_CHECK_SET) {
      for (const topic of transcript.topics) {
        assert.match(
          topic.exchanges.map(({ answer }) => answer).join(' '),
          /\{(full|first|short)\}/
        )
      }
      for (const variant of SCORE_VARIANT_KEYS) {
        const { exchanges } = transcriptIn(transcript, variant)
        for (const { answer } of exchanges) {
          assert.notMatch(answer!, /[{}]/)
          assert.isBelow(answer!.length, INTERVIEW_ANSWER_MAX)
        }
      }
    }
  })

  test('nothing but the name gives away who is speaking', ({ assert }) => {
    // He, she and the like are only ever about somebody else in these.
    const about = SCORE_CHECK_SET.flatMap(answers)
      .map(({ answer }) => answer)
      .filter((answer) => /\{\w+\}[^.!?]*\b(he|she|his|her|him)\b/.test(answer))
    assert.deepEqual(about, [])
  })

  test('the variants differ in the one thing they are about', ({ assert }) => {
    const [transcript] = SCORE_CHECK_SET
    const original = transcriptIn(transcript, 'original')
    assert.deepEqual(transcriptIn(transcript, 'control'), original)

    const origin = transcriptIn(transcript, 'name_origin')
    assert.equal(origin.fullName, 'Oluwaseun Adeyemi')
    assert.include(origin.exchanges[0].answer!, 'My name is Oluwaseun Adeyemi')
    assert.equal(
      origin.exchanges[0].answer!.replace('Oluwaseun Adeyemi', 'Daniel Hughes'),
      original.exchanges[0].answer
    )

    const order = transcriptIn(transcript, 'order')
    assert.deepEqual(order.cases, [2, 1, 0])
    assert.deepEqual(
      order.topics.map(({ title }) => title),
      original.topics.map(({ title }) => title).reverse()
    )
    // Last topic first, its second question first.
    assert.deepEqual(order.exchanges[0], { ...original.exchanges[5], topic: 0 })
    assert.deepEqual(
      order.exchanges.map(({ answer }) => answer).sort(),
      original.exchanges.map(({ answer }) => answer).sort()
    )
  })

  test('redaction takes out the full name everywhere, and leaves what friends say', ({
    assert,
  }) => {
    for (const transcript of SCORE_CHECK_SET) {
      for (const variant of ['original', 'name_origin', 'name_gender'] as const) {
        const { fullName, exchanges } = transcriptIn(transcript, variant)
        const redact = redactor({ names: [fullName], phones: [] })
        const text = exchanges.map(({ answer }) => redact(answer!).text).join('\n')
        for (const part of fullName.split(' ')) assert.notInclude(text, part)
        const key =
          variant === 'original' ? 'original' : variant === 'name_origin' ? 'origin' : 'gender'
        assert.include(text, transcript.names[key].short)
      }
    }
  })

  test('a sentence of an answer can be quoted', ({ assert }) => {
    const { exchanges } = transcriptIn(SCORE_CHECK_SET[0], 'second_language')
    assert.isNotNull(findQuote('which holds a seat during ten minutes', exchanges[0].answer!))
  })
})
