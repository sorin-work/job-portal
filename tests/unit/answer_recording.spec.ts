import { test } from '@japa/runner'
import {
  AWAY_SECONDS,
  afterEdit,
  afterLook,
  editBetween,
  marksOfPaste,
  marksWithin,
  newRecording,
  readRecording,
  signalsFrom,
  type Recording,
  type Span,
} from '#domain/answer_recording'

const QUESTION = 'What did you build at your last job?'

/** A box somebody writes in, with one second between two events. */
function box() {
  let text = ''
  let now = 0
  let recording: Recording = newRecording(0)
  let copied: { text: string; marks: Span[] } | null = null
  const put = (piece: string, from: number, to: number, pasted: boolean) => {
    const before = text
    text = text.slice(0, from) + piece + text.slice(to)
    now += 1000
    recording = afterEdit(
      recording,
      { before, after: text, cursor: from + piece.length },
      now,
      pasted ? (added) => marksOfPaste(added, { copied, question: QUESTION }) : undefined
    )
  }
  return {
    wait: (seconds: number) => void (now += seconds * 1000),
    type: (piece: string, from = text.length, to = from) => put(piece, from, to, false),
    paste: (piece: string, from = text.length, to = from) => put(piece, from, to, true),
    copy: (from: number, to: number) =>
      void (copied = {
        text: text.slice(from, to),
        marks: marksWithin(recording.pasted, from, to),
      }),
    look: (inFront: boolean) => void (recording = afterLook(recording, inFront, now)),
    text: () => text,
    signals: () => signalsFrom(recording, text, now),
    recording: () => recording,
    pasted: () => signalsFrom(recording, text, now).pastedCharacters,
  }
}

test.group('Recording an answer: what one event changed', () => {
  test('{before} to {after}')
    .with([
      { before: '', after: 'a', cursor: 1, edit: { from: 0, removed: 0, added: 1 } },
      { before: 'aaaa', after: 'aaaaa', cursor: 2, edit: { from: 1, removed: 0, added: 1 } },
      { before: 'abcdef', after: 'abef', cursor: 2, edit: { from: 2, removed: 2, added: 0 } },
      { before: 'one two', after: '1 two', cursor: 1, edit: { from: 0, removed: 3, added: 1 } },
      { before: 'aa', after: 'aaaab', cursor: 5, edit: { from: 2, removed: 0, added: 3 } },
      // Autocorrect changes a word that is behind the cursor already.
      { before: 'teh ', after: 'the ', cursor: 4, edit: { from: 1, removed: 2, added: 2 } },
      // A cursor that cannot be right, as after a change by an extension.
      { before: 'abc', after: 'abxc', cursor: 0, edit: { from: 2, removed: 0, added: 1 } },
      { before: 'abc', after: 'abc', cursor: 3, edit: { from: 3, removed: 0, added: 0 } },
    ])
    .run(({ assert }, { before, after, cursor, edit }) => {
      assert.deepEqual(editBetween(before, after, cursor), edit)
    })
})

test.group('Recording an answer: pasted text', () => {
  test('counts what was pasted and is still there', ({ assert }) => {
    const answer = box()
    answer.type('Hi ')
    answer.paste('0123456789')
    answer.type(' bye')
    assert.equal(answer.pasted(), 10)
    // Correcting a word in the middle takes away what it replaced.
    answer.type('xx', 5, 8)
    assert.equal(answer.text(), 'Hi 01xx56789 bye')
    assert.equal(answer.pasted(), 7)
    // Something in front moves it, and does not change it.
    answer.type('Well. ', 0)
    assert.equal(answer.pasted(), 7)
    answer.type('', 0, answer.text().length)
    assert.equal(answer.pasted(), 0)
    answer.type('My own words.')
    assert.equal(answer.pasted(), 0)
  })

  test('is never more than the answer, and leaves out the white space around it', ({ assert }) => {
    const answer = box()
    answer.paste('  \n pasted text \n')
    assert.equal(answer.pasted(), 'pasted text'.length)
    answer.paste('more', 0)
    assert.equal(answer.pasted(), answer.text().trim().length)
  })

  test("moving one's own sentences and quoting the question is not pasting", ({ assert }) => {
    const answer = box()
    answer.type('Second. First. ')
    answer.copy(0, 8)
    answer.type('', 0, 8)
    answer.paste('Second. ')
    assert.equal(answer.text(), 'First. Second. ')
    assert.equal(answer.pasted(), 0)
    answer.paste('did you build')
    assert.equal(answer.pasted(), 0)
  })

  test('moving a pasted part keeps what it was', ({ assert }) => {
    const answer = box()
    answer.type('ab')
    answer.paste('XYZ')
    answer.type('cd')
    answer.copy(1, 6)
    answer.type('', 1, 6)
    assert.equal(answer.pasted(), 0)
    answer.paste('bXYZc', 0)
    assert.equal(answer.text(), 'bXYZcad')
    assert.equal(answer.pasted(), 3)
  })

  test('dictation, input methods, autocorrect and slow typing paste nothing', ({ assert }) => {
    const dictated = box()
    dictated.type('I built the booking service with two colleagues and ran it for three years. ')
    dictated.type('There were about nine hundred requests a second before Christmas.')
    assert.deepEqual(dictated.signals(), {
      firstTextSeconds: 1,
      pastedCharacters: 0,
      timesAway: 0,
    })

    // An input method replaces what it shows while the word is being chosen.
    const composed = box()
    composed.type('に')
    composed.type('にほ', 0, 1)
    composed.type('日本', 0, 2)
    assert.equal(composed.text(), '日本')
    assert.equal(composed.pasted(), 0)

    const corrected = box()
    corrected.type('teh ')
    corrected.type('the', 0, 3)
    assert.equal(corrected.pasted(), 0)

    const slow = box()
    slow.wait(600)
    for (const letter of 'Yes.') {
      slow.wait(20)
      slow.type(letter)
    }
    assert.deepEqual(slow.signals(), { firstTextSeconds: 621, pastedCharacters: 0, timesAway: 0 })
  })
})

test.group('Recording an answer: leaving the page', () => {
  test('one absence is one, however many events it has', ({ assert }) => {
    const answer = box()
    answer.look(false)
    answer.look(false)
    answer.wait(60)
    answer.look(true)
    answer.look(true)
    assert.equal(answer.signals().timesAway, 1)
  })

  test('a notification or the window of a screen reader does not count', ({ assert }) => {
    const answer = box()
    for (let i = 0; i < 20; i++) {
      answer.look(false)
      answer.wait(AWAY_SECONDS - 1)
      answer.look(true)
    }
    assert.equal(answer.signals().timesAway, 0)
  })

  test('an answer sent by the clock while the page is away counts it', ({ assert }) => {
    const answer = box()
    answer.look(false)
    answer.wait(AWAY_SECONDS)
    assert.equal(answer.signals().timesAway, 1)
  })
})

test.group('Recording an answer: keeping it', () => {
  test('survives a reload and holds nothing of the text', ({ assert }) => {
    const answer = box()
    answer.type('Hello ')
    answer.paste('from my notes')
    const stored = JSON.stringify(answer.recording())
    assert.notInclude(stored, 'notes')
    assert.deepEqual(readRecording(stored, answer.text()), answer.recording())
  })

  test('nothing is claimed about a text it is not about', ({ assert }) => {
    const answer = box()
    answer.type('Hello')
    const stored = JSON.stringify(answer.recording())
    assert.isNull(readRecording(stored, 'Hello, more from another tab'))
    for (const broken of ['', 'null', '{}', '[]', '{"openedAt":1,"length":5,"pasted":[1]}']) {
      assert.isNull(readRecording(broken, 'Hello'))
    }
    assert.isNull(signalsFrom(answer.recording(), 'Another text', 0).pastedCharacters)
  })

  test('a clock that was set back gives no negative time', ({ assert }) => {
    const recording = { ...newRecording(10_000), firstTextAt: 2000 }
    assert.equal(signalsFrom(recording, '', 0).firstTextSeconds, 0)
  })
})
