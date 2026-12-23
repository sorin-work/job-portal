import { test } from '@japa/runner'
import {
  documentName,
  documentType,
  fits,
  formatSize,
  isLate,
  isReminderTime,
  mayRemind,
  progress,
  soundsLikeIdentity,
  stepState,
  type DocumentStatus,
  type PersonFacts,
  type StepFacts,
} from '#domain/project_start'

const step = (overrides: Partial<StepFacts> = {}): StepFacts => ({
  id: 1,
  kind: 'read',
  tickedBy: null,
  validFrom: 1,
  ...overrides,
})

const facts = (overrides: Partial<PersonFacts> = {}): PersonFacts => ({
  waived: new Set(),
  ticked: new Set(),
  text: new Map(),
  documents: new Map(),
  shown: new Set(),
  ...overrides,
})

test.group('Before the start: one step', () => {
  test('a text counts from the revision on that the team still accepts', ({ assert }) => {
    for (const kind of ['read', 'sign'] as const) {
      const text = new Map([[1, 2]])
      assert.equal(stepState(step({ kind }), facts()), 'todo')
      assert.equal(stepState(step({ kind, validFrom: 1 }), facts({ text })), 'done')
      assert.equal(stepState(step({ kind, validFrom: 2 }), facts({ text })), 'done')
      assert.equal(stepState(step({ kind, validFrom: 3 }), facts({ text })), 'again')
    }
  })

  test('a document with status {status} is "{state}"')
    .with([
      { status: 'waiting', state: 'check' },
      { status: 'accepted', state: 'done' },
      { status: 'refused', state: 'refused' },
    ] as const)
    .run(({ assert }, { status, state }) => {
      const documents = new Map<number, DocumentStatus>([[1, status]])
      assert.equal(stepState(step({ kind: 'document' }), facts({ documents })), state)
    })

  test('a test is done or not, and a tick is with whoever ticks', ({ assert }) => {
    assert.equal(stepState(step({ kind: 'test' }), facts()), 'todo')
    assert.equal(stepState(step({ kind: 'test' }), facts({ shown: new Set([1]) })), 'done')
    const mine = step({ kind: 'todo', tickedBy: 'person' })
    const theirs = step({ kind: 'todo', tickedBy: 'company' })
    assert.equal(stepState(mine, facts()), 'todo')
    assert.equal(stepState(theirs, facts()), 'company')
    assert.equal(stepState(theirs, facts({ ticked: new Set([1]) })), 'done')
  })

  test('not needed, unless it is done all the same', ({ assert }) => {
    const waived = new Set([1])
    assert.equal(stepState(step(), facts({ waived })), 'waived')
    assert.equal(stepState(step(), facts({ waived, text: new Map([[1, 1]]) })), 'done')
  })
})

test.group('Before the start: ready', () => {
  const list = [
    step(),
    step({ id: 2, kind: 'document' }),
    step({ id: 3, kind: 'todo', tickedBy: 'company' }),
  ]

  test('only when nothing is open, and never without a list', ({ assert }) => {
    assert.isFalse(progress([], facts()).ready)
    const all = facts({
      text: new Map([[1, 1]]),
      documents: new Map([[2, 'accepted']]),
      waived: new Set([3]),
    })
    const done = progress(list, all)
    assert.isTrue(done.ready)
    assert.deepEqual([done.settled, done.withPerson, done.waitsForCompany], [3, [], false])
  })

  test('who waits for whom', ({ assert }) => {
    const fresh = progress(list, facts())
    // The company's own part is not urgent while the person has theirs to do.
    assert.isFalse(fresh.waitsForCompany)
    assert.deepEqual(fresh.withPerson, [1, 2])
    const handedIn = progress(list, facts({ documents: new Map([[2, 'waiting']]) }))
    assert.isTrue(handedIn.waitsForCompany)
    assert.isTrue(fits('waiting', handedIn))
    assert.isTrue(fits('open', handedIn))
    const through = progress(
      list,
      facts({ text: new Map([[1, 1]]), documents: new Map([[2, 'accepted']]) })
    )
    assert.isTrue(through.waitsForCompany)
    assert.isFalse(fits('open', through))
    assert.isFalse(fits('ready', through))
    assert.isTrue(fits('all', through))
  })
})

test.group('Before the start: reminders', () => {
  const now = new Date('2027-03-10T10:00:00Z')
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000)

  test('on working days by day only', ({ assert }) => {
    assert.isTrue(isReminderTime({ day: '2027-03-10', hour: 9 }))
    assert.isTrue(isReminderTime({ day: '2027-03-12', hour: 16 }))
    assert.isFalse(isReminderTime({ day: '2027-03-10', hour: 8 }))
    assert.isFalse(isReminderTime({ day: '2027-03-10', hour: 17 }))
    assert.isFalse(isReminderTime({ day: '2027-03-13', hour: 12 }))
  })

  test('late after a week, or after two days when the first day is near', ({ assert }) => {
    const late = (days: number, startsOn: string) =>
      isLate({ since: daysAgo(days), startsOn }, now, '2027-03-10')
    assert.isTrue(late(7, '2027-06-01'))
    assert.isFalse(late(6, '2027-06-01'))
    assert.isTrue(late(2, '2027-03-17'))
    assert.isFalse(late(2, '2027-03-18'))
    assert.isFalse(late(1, '2027-03-11'))
    assert.isTrue(late(2, '2027-03-01'))
  })

  test('once a week, four times, and again when something new was asked', ({ assert }) => {
    assert.isTrue(mayRemind(null, daysAgo(9), now))
    assert.isFalse(mayRemind({ sentAt: daysAgo(6.9), unheard: 0 }, daysAgo(1), now))
    assert.isTrue(mayRemind({ sentAt: daysAgo(7), unheard: 3 }, daysAgo(30), now))
    assert.isFalse(mayRemind({ sentAt: daysAgo(20), unheard: 4 }, daysAgo(30), now))
    assert.isTrue(mayRemind({ sentAt: daysAgo(20), unheard: 4 }, daysAgo(8), now))
  })
})

test.group('Before the start: files', () => {
  const bytes = (...list: number[]) => Uint8Array.from(list)

  test('a file is what its first bytes say', ({ assert }) => {
    assert.equal(documentType(new TextEncoder().encode('%PDF-1.7')), 'pdf')
    assert.equal(documentType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0)), 'jpg')
    assert.equal(documentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'png')
    assert.isNull(documentType(new TextEncoder().encode('<html><b')))
    assert.isNull(documentType(bytes(0xff, 0xd8)))
    assert.isNull(documentType(bytes()))
  })

  test('a name is safe and has the true ending', ({ assert }) => {
    assert.equal(documentName('insurance.jpeg', 'pdf'), 'insurance.pdf')
    assert.equal(documentName('C:\\papers\\my "proof".PDF', 'pdf'), 'my proof.pdf')
    assert.equal(documentName('../../etc/passwd', 'png'), 'passwd.png')
    assert.equal(documentName('a\r\nSet-Cookie: x', 'pdf'), 'aSet-Cookie: x.pdf')
    assert.equal(documentName('.pdf', 'pdf'), 'document.pdf')
    assert.isAtMost(documentName('x'.repeat(500), 'pdf').length, 124)
    assert.equal(formatSize(300), '1 KB')
    assert.equal(formatSize(1_500_000), '1.4 MB')
  })

  test('words that sound like an identity document', ({ assert }) => {
    for (const text of ['Copy of your passport', 'ID card', "Driver's license", 'Reisepass']) {
      assert.isTrue(soundsLikeIdentity(text), text)
    }
    for (const text of ['Proof of insurance', 'Your diploma', 'A valid idea']) {
      assert.isFalse(soundsLikeIdentity(text), text)
    }
  })
})
