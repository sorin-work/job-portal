import { test } from '@japa/runner'
import { findGaps, gapsInAdvert, gapsMessage, listGaps, newGaps } from '#domain/advert_gaps'

test.group('findGaps', () => {
  test('finds {0}')
    .with([
      ['Salary: [salary range]', '[salary range]'],
      ['## Salary\n\n[salary range]\n\nApply now.', '[salary range]'],
      ['- [benefits]\n- Coffee', '[benefits]'],
      ['You get **[number]** days off', '[number]'],
      ['Join [Company Name] today', '[Company Name]'],
      ['We start on [start date].', '[start date]'],
      ['A team in [your city]', '[your city]'],
      ['[Salary range]\n\nWe are a small team.', '[Salary range]'],
      ['Escaped \\[location\\]', '[location]'],
      ['[salary range](to be confirmed)', '[salary range]'],
      ['[salary range] (gross)', '[salary range]'],
      ['[TBD]', '[TBD]'],
      ['[fill in: Gehaltsspanne]', '[fill in: Gehaltsspanne]'],
      ['[insert perks here]', '[insert perks here]'],
    ])
    .run(({ assert }, [text, gap]) => assert.deepEqual(findGaps(text), [gap]))

  test('leaves alone {$self}')
    .with([
      'See [our site](https://example.com/jobs) for more',
      '[location](https://maps.example.com/a_(b) "Map")',
      '[salary](/salaries)',
      '![company](https://example.com/logo.png)',
      'See [our site][company]\n\n[company]: https://example.com',
      '[salary]: https://example.com/pay',
      'A claim[^1]\n\n[^1]: The source.',
      'As shown in [1] and [2]',
      'Developer [m/f/d]',
      'Developer [m/w/d] [remote] [EU only] [full time] [contract]',
      '- [x] done\n- [ ] open',
      '[5 years] of experience',
      'The [Platform Team] in the [Berlin office]',
      '[Benefits]\n- Free fruit',
      '[Benefits]\n\n- Free fruit',
      '[Location]: Berlin',
      '**[Salary]**: 60k EUR',
      '`list[number]` and list[number]',
      '```\n[salary range]\n```',
      'Nothing here',
    ])
    .run(({ assert }, text) => assert.deepEqual(findGaps(text), []))

  test('names each gap once', ({ assert }) => {
    assert.deepEqual(findGaps('[location] or [Location], [salary range]'), [
      '[location]',
      '[salary range]',
    ])
  })
})

test.group('Gaps of an advert', () => {
  test('come from every part that people can read', ({ assert }) => {
    assert.deepEqual(
      gapsInAdvert({
        title: 'Developer at [company name]',
        description: 'Pay: [salary range]',
        location: '[city]',
        tags: ['[name]'],
        questions: [{ prompt: 'Can you work in [location]?' }],
      }),
      ['[company name]', '[city]', '[salary range]', '[name]', '[location]']
    )
  })

  test('newGaps ignores those that were there before', ({ assert }) => {
    const before = { title: 'Dev', description: 'Pay: [Salary range]' }
    assert.deepEqual(newGaps(before, { ...before, description: 'Pay is [salary range]' }), [])
    assert.deepEqual(newGaps(before, { ...before, title: 'Dev in [city]' }), ['[city]'])
  })

  test('the message names them, but not a hundred', ({ assert }) => {
    assert.include(gapsMessage(['[city]', '[date]']), '[city], [date]')
    assert.equal(listGaps(['a', 'b', 'c', 'd', 'e', 'f', 'g']), 'a, b, c, d, e and 2 more')
  })
})
