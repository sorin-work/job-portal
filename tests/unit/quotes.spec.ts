import { test } from '@japa/runner'
import { findQuote } from '#domain/quotes'

const ANSWER = `EXPLAIN ANALYZE showed a sequential scan over 40 million rows. I didn’t trust it — the “planner” ignored
the index.  A partial index brought it from 2 seconds to 15 milliseconds, around 900,000 requests a day…
In the end I was unable to do it alone, and I can't say why.`

const found = (quote: string, text = ANSWER) =>
  findQuote(quote, text)?.map(({ start, end }) => text.slice(start, end)) ?? null

test.group('Quotes', () => {
  test('a word for word quote is found: {$self}')
    .with([
      'showed a sequential scan over 40 million rows',
      'In the end I was unable to do it alone',
      'EXPLAIN ANALYZE showed a sequential scan',
      "and I can't say why.",
    ])
    .run(({ assert }, quote) => assert.lengthOf(found(quote)!, 1))

  test('white space, case, quotation marks and the ends may differ', ({ assert }) => {
    assert.deepEqual(found("i DIDN'T trust it"), ['I didn’t trust it'])
    assert.deepEqual(found("the 'planner' ignored the index"), ['the “planner” ignored\nthe index'])
    assert.deepEqual(found('the "planner" ignored\n\n the index!'), [
      'the “planner” ignored\nthe index',
    ])
    assert.deepEqual(found('“... A partial index brought it from 2 seconds …”'), [
      'A partial index brought it from 2 seconds',
    ])
    assert.deepEqual(found('requests a day... in the end i was'), [
      'requests a day…\nIn the end I was',
    ])
  })

  test('an ellipsis joins parts that are there in this order', ({ assert }) => {
    const parts = ['A partial index', 'to 15 milliseconds']
    for (const gap of ['...', ' … ', ' [...] ', ' (…) ']) {
      assert.deepEqual(found(parts.join(gap)), parts)
    }
    assert.isNull(found('to 15 milliseconds ... A partial index'))
    assert.isNull(found('A partial index ... to 3 milliseconds'))
    // Single words from anywhere would make any sentence.
    assert.isNull(found('planner ... brought ... requests ... alone'))
  })

  test('different words are not a quote: {$self}')
    .with([
      'showed an index scan over 40 million rows',
      'showed a sequential scan over 40 billion rows',
      'I trusted it and the planner ignored the index',
      'The candidate reads query plans',
      'EXPLAIN ANALYZE showed a scan over 40 million rows',
    ])
    .run(({ assert }, quote) => assert.isNull(found(quote)))

  test('it does not begin or end inside a word or a number: {$self}')
    .with([
      'able to do it alone',
      'and around 900',
      '15 milliseconds, around 900',
      'do it alone, and I can',
      'million rows. I did',
    ])
    .run(({ assert }, quote) => assert.isNull(found(quote)))

  test('a part of a word joined with a hyphen, or of a decimal, is another word', ({ assert }) => {
    assert.isNull(found('technical work every day', 'I did non-technical work every day.'))
    assert.isNull(found('5 seconds for every page', 'It took 1.5 seconds for every page.'))
    // The second place fits, although the first does not.
    assert.isNotNull(
      found(
        'technical work every day',
        'Non-technical work every day, then technical work every day'
      )
    )
  })

  test('a quote that says nothing is none: {$self}')
    .with(['', '...', 'the', 'index', 'I was', 'the index', '" "', 'a day in the'])
    .run(({ assert }, quote) => assert.isNull(found(quote, `${ANSWER} a day in the`)))

  test('accents may be written in two ways', ({ assert }) => {
    const text = 'J’ai développé une API à Orléans'
    assert.deepEqual(found("j'ai développé une API".normalize('NFD'), text), [
      'J’ai développé une API',
    ])
    assert.isNotNull(found('développé une API à', text.normalize('NFD')))
  })

  test('scripts without spaces need fewer words', ({ assert }) => {
    const text = '我负责维护支付系统,每天处理两百万笔交易。'
    assert.deepEqual(found('维护支付系统', text), ['维护支付系统'])
    assert.isNull(found('支付', text))
    assert.isNull(found('维护物流系统', text))
  })

  test('characters nobody sees do not matter', ({ assert }) => {
    assert.isNotNull(
      found('a partial index on the table', 'A par\u00adtial in\u200bdex on the table')
    )
  })
})
