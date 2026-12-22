import { test } from '@japa/runner'
import { maskPersonal } from '#domain/mask'

const person = {
  fullName: 'Will van den Bergh-Ionescu',
  phone: '+31 6 1234 5678',
  alsoRemove: ['Meridian Bikes', 'Utrecht'],
}
const mask = (text: string) => maskPersonal(text, person)

test.group('maskPersonal', () => {
  const removed: Array<[string, string]> = [
    ['Write to will.b@example.co.uk.', 'Write to [removed].'],
    ['Mail: will (at) example (dot) com', 'Mail: [removed]'],
    ['will [at] example.com', '[removed]'],
    ['ｗｉｌｌ＠ｅｘａｍｐｌｅ．ｃｏｍ', '[removed]'],
    ['See https://example.org/me?x=1 for more', 'See [removed] for more'],
    ['See www.bergh.example/cv', 'See [removed]'],
    ['github.com/willb and willb.dev', '[removed] and [removed]'],
    ['I am @willb on most sites', 'I am [removed] on most sites'],
    ['Call +44 7700 900123 today', 'Call [removed] today'],
    ['Call 0612345678', 'Call [removed]'],
    ['Call (020) 7946 0958', 'Call [removed]'],
    ['Call 612 345 678', 'Call [removed]'],
    ['06.12.34.56.78', '[removed]'],
    ['my number is 1234 5678', 'my number is [removed]'],
    ['Will van den Bergh-Ionescu, engineer', '[removed], engineer'],
    ['will van den bergh ionescu', '[removed]'],
    ['Ionescu, Will', '[removed]'],
    ["BERGH's code", "[removed]'s code"],
    ['Will and Ionéscu', '[removed] and [removed]'],
    ['At meridian bikes in Utrecht', 'At [removed] in [removed]'],
  ]
  for (const [text, expected] of removed) {
    test(text, ({ assert }) => assert.equal(mask(text), expected))
  }

  const kept = [
    'I will lead the team for five more years.',
    'Node.js, Vue.js, ASP.NET, Socket.io and main.py',
    'Uses @angular/core and @types/node every day',
    'From 2015 - 2019 (2020/2021)',
    '03/2019 - 05/2021, then 12.06.2021',
    'Served 10 000 000 requests, 250.000.000 rows, 1,000,000 users',
    'Runs on 192.168.100.200, version 1.2.3',
    'Cut it from 40 s to 2 s. It was fun, e.g. on call 24/7.',
    'den, van and von are words',
  ]
  for (const text of kept) {
    test(`keeps: ${text}`, ({ assert }) => assert.equal(mask(text), text))
  }

  test('a label only loses the whole name', ({ assert }) => {
    const julia = { fullName: 'Julia Meyer', phone: null, wholeNameOnly: true }
    assert.equal(maskPersonal('Julia', julia), 'Julia')
    assert.equal(maskPersonal('julia meyer', julia), '[removed]')
  })

  test('long text without spaces takes no time', ({ assert }) => {
    const started = Date.now()
    for (const part of ['a', 'a.', '1 ', 'a-', '@a', '(at)']) mask(part.repeat(5000))
    assert.isBelow(Date.now() - started, 1000)
  })
})
