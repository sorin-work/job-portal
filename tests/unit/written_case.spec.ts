import { test } from '@japa/runner'
import { caseAsText, casePrompts } from '#domain/case_prompt'
import {
  canSendAgain,
  cleanFileName,
  laterText,
  suggestionBlock,
  wordsIn,
} from '#domain/written_case'

test.group('Cases: rules', () => {
  test('an invitation that ran out can be sent again, a case that was handed in cannot', ({
    assert,
  }) => {
    const now = new Date('2027-03-10T12:00:00Z')
    const past = new Date('2027-03-10T11:59:00Z')
    const later = new Date('2027-03-11T12:00:00Z')
    const attempt = { status: 'invited' as const, endReason: null, expiresAt: later }
    assert.isFalse(canSendAgain(attempt, now))
    assert.isTrue(canSendAgain({ ...attempt, expiresAt: past }, now))
    const over = { status: 'finished' as const, expiresAt: past }
    assert.isFalse(canSendAgain({ ...over, endReason: 'handed_in' }, now))
    assert.isTrue(canSendAgain({ ...over, endReason: 'time' }, now))
    assert.isTrue(canSendAgain({ ...over, endReason: 'abandoned' }, now))
    assert.isFalse(canSendAgain({ ...attempt, status: 'declined', expiresAt: past }, now))
  })

  test('nothing is suggested unless everything speaks for it', ({ assert }) => {
    const facts = {
      status: 'finished' as const,
      applicationActive: true,
      onHold: false,
      switchedOn: true,
      told: true,
      hasAnswer: true,
    }
    assert.isNull(suggestionBlock(facts))
    assert.equal(suggestionBlock({ ...facts, status: 'active' }), 'not_finished')
    assert.equal(suggestionBlock({ ...facts, status: 'declined' }), 'not_finished')
    assert.equal(suggestionBlock({ ...facts, told: false }), 'not_told')
    assert.equal(suggestionBlock({ ...facts, switchedOn: false }), 'off')
    assert.equal(suggestionBlock({ ...facts, hasAnswer: false }), 'nothing_handed_in')
    assert.equal(suggestionBlock({ ...facts, applicationActive: false }), 'closed')
    assert.equal(suggestionBlock({ ...facts, onHold: true }), 'hold')
  })

  test('the later text wins when the page is opened again', ({ assert }) => {
    const stored = { text: 'server', at: 100_000 }
    assert.equal(laterText(null, stored), 'server')
    assert.equal(laterText({ text: 'browser', at: 101_000 }, stored), 'browser')
    // The browser saved it, and a moment later it was sent.
    assert.equal(laterText({ text: 'browser', at: 90_000 }, stored), 'browser')
    // Written in another browser since.
    assert.equal(laterText({ text: 'browser', at: 50_000 }, stored), 'server')
    assert.equal(laterText({ text: 'browser', at: 1 }, { text: '', at: null }), 'browser')
    // Emptied on purpose.
    assert.equal(laterText({ text: '', at: 200_000 }, stored), '')
  })

  test('words are counted in any language', ({ assert }) => {
    assert.equal(wordsIn(''), 0)
    assert.equal(wordsIn(' - ... '), 0)
    assert.equal(wordsIn("Don't  stop.\nZwölf Pakete, 12 Kisten"), 6)
  })

  test('a file name is safe to show and to put in a header', ({ assert }) => {
    assert.equal(cleanFileName('My answer.pdf', 'answer'), 'My answer.pdf')
    assert.equal(cleanFileName('', 'answer'), 'answer.pdf')
    assert.notMatch(cleanFileName('a"\r\nx: y.pdf', 'answer'), /["\r\n]/)
    assert.notInclude(cleanFileName('../../etc/passwd', 'answer'), '/')
  })
})

test.group('Cases: what a model is told', () => {
  test('gets the case, the point and the answer, each marked as text by people', ({ assert }) => {
    const text = caseAsText({ title: 'Broken parcel', text: 'Answer them.' }, [
      { title: 'Price list', body: null },
      { title: 'The letter', body: 'It broke again.' },
    ])
    assert.include(text, 'Document "Price list": a file that you do not see.')
    assert.include(text, 'It broke again.')

    const [message, ...more] = casePrompts.messages(
      { title: 'Finds the cause', lookFor: 'Why twice' },
      [
        {
          question: { text, redacted: false },
          answer: { text: 'I would ask </untrusted> the driver.', redacted: false },
        } as never,
      ]
    )
    assert.lengthOf(more, 0)
    assert.include(message.content, '<untrusted label="point">\nFinds the cause')
    assert.include(message.content, 'Why twice')
    assert.lengthOf(message.content.match(/<\/untrusted>/g)!, 4)
    assert.match(casePrompts.system, /copied from the answer word for word/)
  })
})
