import { test } from '@japa/runner'
import {
  REJECTION_LIMITS,
  REJECTION_REASONS,
  cleanMessage,
  copiedPassages,
  leftOverLabel,
  reasonText,
  remarksOnDraft,
  stillThere,
  tidyRejectionDraft,
} from '#domain/rejection'

test.group('Reasons', () => {
  test('are about the job and invite no legal trouble', ({ assert }) => {
    for (const [key, text] of Object.entries(REJECTION_REASONS)) {
      assert.isAtMost(key.length, 32)
      assert.notMatch(
        text,
        /\b(you|your|age|young|old|family|child\w*|health|national\w*|origin|permit|visa|cultur\w*|team|personality|overqualified)\b/i
      )
    }
  })

  test('an unknown key says nothing', ({ assert }) => {
    assert.equal(reasonText('filled'), 'The position has been filled.')
    for (const key of [null, '', 'gone', 'toString']) assert.isNull(reasonText(key))
  })
})

test.group('The text of a rejection', () => {
  test('is stored without hidden signs and holes', ({ assert }) => {
    assert.equal(cleanMessage('  One \r\n\r\n\r\n\r\nTwo\u202e\u200b  \n'), 'One\n\nTwo')
    assert.equal(cleanMessage('\u200b \n'), '')
  })

  test('labels of what was taken out are found', ({ assert }) => {
    assert.equal(leftOverLabel('Thank you, [Name].'), '[Name]')
    assert.isNull(leftOverLabel('Our stack [see the advert] is Go.'))
  })

  test('a draft loses greeting, goodbye and Markdown', ({ assert }) => {
    assert.equal(
      tidyRejectionDraft(
        'Dear Casey,\n\n**We** need more experience with Go.\n\n- And Kafka.\n\nKind regards,\nDana'
      ),
      'We need more experience with Go.\n\nAnd Kafka.'
    )
    assert.equal(tidyRejectionDraft('Best practices matter to us.'), 'Best practices matter to us.')
    assert.equal(tidyRejectionDraft('  '), '')
  })

  test('a draft that is too long ends with a sentence', ({ assert }) => {
    const draft = tidyRejectionDraft('This is one sentence. '.repeat(100))
    assert.isAtMost(draft.length, REJECTION_LIMITS.message)
    assert.isTrue(draft.endsWith('sentence.'))
  })
})

test.group('Passages from notes', () => {
  const note = 'Nice, but he was completely lost when we asked about database indexes. Slow, too.'

  test('five words in a row are found, whatever the case and the signs', ({ assert }) => {
    assert.deepEqual(
      copiedPassages('In the talk you were: completely lost, when WE asked about them.', [note]),
      ['completely lost, when WE asked about']
    )
    assert.deepEqual(copiedPassages('We asked about database design.', [note]), [])
    assert.deepEqual(copiedPassages('', [note]), [])
  })

  test('apostrophes do not split words, and two passages are two', ({ assert }) => {
    const notes = ["Didn't know Go", 'She could not explain her own code to us at all']
    assert.deepEqual(copiedPassages('didn’t know Go', notes), [])
    assert.lengthOf(
      copiedPassages(
        'You could not explain her own code. Later: lost when we asked about database.',
        [...notes, note]
      ),
      2
    )
  })

  test('two notes do not make one passage', ({ assert }) => {
    assert.deepEqual(
      copiedPassages('one two three four five six', ['one two three', 'four five six']),
      []
    )
  })

  test('what the advert says as well is no secret', ({ assert }) => {
    const advert = 'You have five years of experience with PostgreSQL.'
    const text = 'We look for five years of experience with PostgreSQL.'
    assert.lengthOf(copiedPassages(text, [advert]), 1)
    assert.deepEqual(copiedPassages(text, [advert], advert), [])
  })

  test('scripts without spaces are compared by sign', ({ assert }) => {
    const chinese = '他对数据库索引完全不了解而且回答很慢'
    assert.deepEqual(copiedPassages(`我们认为${chinese}。`, [chinese]), [chinese])
    assert.deepEqual(copiedPassages('数据库索引', [chinese]), [])
  })
})

test.group('Remarks on a draft', () => {
  const sources = {
    notes: ['Did not know how an index works. Three years of Go, the job needs five.'],
    advert: 'Backend Engineer\nGo and PostgreSQL in Lisbon.',
    known: 'Harbour Analytics',
  }
  const kinds = (text: string) =>
    remarksOnDraft(text, sources).map(({ kind, quote }) => `${kind}: ${quote}`)

  test('a careful draft has none', ({ assert }) => {
    assert.deepEqual(
      kinds(
        'The job at Harbour Analytics needs 5 years with Go, and you have three. I would read up on how PostgreSQL uses an index.'
      ),
      []
    )
  })

  test('promises, the person, and facts from nowhere', ({ assert }) => {
    assert.deepEqual(kinds('We will contact you in spring.'), [
      'promise: We will contact you in spring.',
    ])
    assert.deepEqual(kinds('It was close. Your accent made it hard to follow.'), [
      'personal: Your accent made it hard to follow.',
    ])
    assert.deepEqual(
      kinds('You lack experience with Kubernetes. The job needs 7 years, or eight.'),
      ['unknown: Kubernetes', 'unknown: 7', 'unknown: eight']
    )
  })

  test('capitals say nothing in German, numbers do', ({ assert }) => {
    assert.deepEqual(
      kinds(
        'Für die Stelle suchen wir mehr Erfahrung mit Datenbanken, und im Gespräch fehlten uns Beispiele aus 9 Projekten.'
      ),
      ['unknown: 9']
    )
  })

  test('a remark goes when its words go', ({ assert }) => {
    const remark = { kind: 'unknown', quote: '5' } as const
    assert.isTrue(stillThere('It needs 5 years.', remark))
    assert.isFalse(stillThere('It needs 15 years.', remark))
    assert.isTrue(stillThere('(C++?)', { kind: 'unknown', quote: 'C++' }))
    assert.isTrue(stillThere('我们认为他对数据库', { kind: 'copied', quote: '他对数据库' }))
  })
})
