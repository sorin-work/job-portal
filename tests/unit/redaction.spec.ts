import { test } from '@japa/runner'
import { redactor } from '#domain/redaction'

const ana = redactor({ names: ['Ana-Maria Popescu'], phones: ['+44 7700 900123'] })

test.group('Redaction', () => {
  test('takes out names, email addresses and the phone number: {0}')
    .with([
      ['I am Ana-Maria Popescu.', 'I am [name].'],
      ['POPESCU, ANA-MARIA here', '[name] here'],
      ['Regards, Ana', 'Regards, [name]'],
      ["popescu's service", "[name]'s service"],
      ['see github.com/ana-maria-popescu', 'see github.com/[name]'],
      ['Write to ana.popescu+jobs@mail.example.com!', 'Write to [email]!'],
      ['or someone.else@example.org', 'or [email]'],
      ['Call 07700 900-123 or +44 (0)7700 900123.', 'Call [phone] or [phone].'],
    ])
    .run(({ assert }, [text, expected]) => assert.equal(ana(text).text, expected))

  test('leaves everything else: {$self}')
    .with([
      'We had 40 000 000 rows and 2019-2023 was hard.',
      'An analysis of the banana service',
      'We deployed @adonisjs/core and paid $ 1 200 300.',
    ])
    .run(({ assert }, text) => assert.equal(ana(text).text, text))

  test('a short name that is a word is only taken out when written like a name', ({ assert }) => {
    const will = redactor({ names: ['Will de Do'], phones: [] })
    assert.equal(
      will('Will here. I will do it, de facto. WILL!').text,
      '[name] here. I will do it, de facto. [name]!'
    )
  })

  test('names with accents and without spaces around them', ({ assert }) => {
    const jose = redactor({ names: ['José Núñez'], phones: [] })
    assert.equal(jose('Jose Nunez, José, nuñez and Núñez').text, '[name], [name], nuñez and [name]')
    const wang = redactor({ names: ['王小明'], phones: [] })
    assert.equal(wang('我叫王小明,负责支付').text, '我叫[name],负责支付')
  })

  test('a name with signs in it is no pattern', ({ assert }) => {
    const odd = redactor({ names: ['A.*+ (B) [x', '', '???'], phones: ['', '12'] })
    assert.equal(odd('Anything goes 12').text, 'Anything goes 12')
  })

  test('the way back gives what was written', ({ assert }) => {
    const text = 'My name is Ana and I ran it. Mail ana@x.example, please.'
    const { text: redacted, original } = ana(text)
    assert.equal(redacted, 'My name is [name] and I ran it. Mail [email], please.')
    const back = (part: string) => {
      const start = redacted.indexOf(part)
      return original({ start, end: start + part.length })
    }
    assert.equal(back('is [name] and I'), 'is Ana and I')
    assert.equal(back('and I ran it'), 'and I ran it')
    assert.equal(back('name] and'), 'Ana and')
    assert.equal(back('Mail [email], please.'), 'Mail ana@x.example, please.')
    assert.equal(back(redacted), text)
  })
})
