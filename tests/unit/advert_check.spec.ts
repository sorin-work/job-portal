import { test } from '@japa/runner'
import { sentenceAround, stillSays, tidyRemarks } from '#domain/advert_check'

const advert = {
  title: 'Rockstar Developer',
  description: `## About us

We’re a **young** team of “digital natives”, e.g. gamers. You join [our crew](https://x.example).

- 10+ years of React
- Java, Go *and* Rust`,
  questions: ['How old are you?'],
}

test.group('Quotes', () => {
  test('{0} is found')
    .with([
      ['young team', 'We’re a young team of “digital natives”, e.g. gamers.'],
      [
        'We\'re a young team of "digital natives"',
        'We’re a young team of “digital natives”, e.g. gamers.',
      ],
      ['We’re a **young** team', 'We’re a young team of “digital natives”, e.g. gamers.'],
      ['You join our crew.', 'You join our crew.'],
      ['- 10+ years of react', '10+ years of React'],
      ['Java, Go and Rust', 'Java, Go and Rust'],
      ['a young … gamers', 'We’re a young team of “digital natives”, e.g. gamers.'],
    ])
    .run(({ assert }, [quote, sentence]) => {
      assert.equal(sentenceAround(advert.description, quote), sentence)
      assert.isTrue(stillSays(advert, sentence))
    })

  test('{$self} is not')
    .with(['native', 'You must be under 30', 'a', '', '...', '**', 'young crew'])
    .run(({ assert }, quote) => assert.isNull(sentenceAround(advert.description, quote)))
})

test.group('tidyRemarks', () => {
  test('keeps remarks about the advert and drops the others', ({ assert }) => {
    const { remarks, dropped } = tidyRemarks(
      [
        { quote: 'young team', kind: 'wording', comment: 'Puts off older people.' },
        { quote: 'Rockstar', kind: 'joke', comment: 'Unclear.', suggestion: ' ' },
        {
          quote: 'How old are you?',
          kind: 'wording',
          comment: 'Do not ask.',
          suggestion: 'Drop it',
        },
        { quote: 'Native speakers only', kind: 'wording', comment: 'Not in there.' },
        { quote: '10+ years of React', kind: 'unclear' },
        'nonsense',
        null,
      ],
      advert
    )
    assert.equal(dropped, 4)
    assert.deepEqual(remarks, [
      {
        quote: 'We’re a young team of “digital natives”, e.g. gamers.',
        kind: 'wording',
        comment: 'Puts off older people.',
        suggestion: null,
      },
      { quote: 'Rockstar Developer', kind: 'other', comment: 'Unclear.', suggestion: null },
      { quote: 'How old are you?', kind: 'wording', comment: 'Do not ask.', suggestion: 'Drop it' },
    ])
  })

  test('is fine with anything that is not a list', ({ assert }) => {
    assert.deepEqual(tidyRemarks('no', advert), { remarks: [], dropped: 0 })
  })
})
