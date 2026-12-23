import { test } from '@japa/runner'
import {
  TALK_LIMITS,
  TALK_PLACE_MAX,
  isAhead,
  listNames,
  placeBefore,
  readPlace,
  readTime,
  readTimes,
  talkState,
} from '#domain/talk'

const now = new Date('2027-03-01T12:00:00Z')
const BERLIN = 'Europe/Berlin'

test.group('Times for a talk, as typed', () => {
  test('become the moment they mean', ({ assert }) => {
    assert.deepEqual(readTime({ date: '2027-03-02', time: '10:00' }, BERLIN, now), {
      at: new Date('2027-03-02T09:00:00Z'),
    })
  })

  test('an hour that does not exist is refused in words', ({ assert }) => {
    const read = readTime({ date: '2027-03-28', time: '02:30' }, BERLIN, now) as any
    assert.match(read.problem, /there is no 02:30/)
  })

  test('an hour that comes twice needs a choice', ({ assert }) => {
    const autumn = new Date('2027-10-01T12:00:00Z')
    const typed = { date: '2027-10-31', time: '02:30' }
    const open = readTime(typed, BERLIN, autumn) as any
    assert.match(open.problem, /comes twice/)
    assert.deepEqual(open.twice, ['GMT+2', 'GMT+1'])
    const at = (turn: 'first' | 'second') =>
      (readTime({ ...typed, turn }, BERLIN, autumn) as any).at.toISOString()
    assert.equal(at('first'), '2027-10-31T00:30:00.000Z')
    assert.equal(at('second'), '2027-10-31T01:30:00.000Z')
    // A choice left over from another day changes nothing.
    assert.deepEqual(
      readTime({ date: '2027-10-30', time: '02:30', turn: 'second' }, BERLIN, autumn),
      { at: new Date('2027-10-30T00:30:00Z') }
    )
  })

  test('the past, the next hour and the far future are refused', ({ assert }) => {
    const problem = (date: string, time: string) =>
      (readTime({ date, time }, 'UTC', now) as any).problem
    assert.match(problem('2027-02-28', '10:00'), /at least an hour/)
    assert.match(problem('2027-03-01', '12:59'), /at least an hour/)
    assert.isUndefined(problem('2027-03-01', '13:00'))
    assert.match(problem('2027-12-01', '10:00'), /180 days/)
  })

  test('nonsense is refused', ({ assert }) => {
    for (const typed of [
      { date: '2027-02-30', time: '10:00' },
      { date: '', time: '10:00' },
      { date: '2027-03-02', time: '25:00' },
      { date: '2027-03-02', time: '' },
    ]) {
      assert.property(readTime(typed, 'UTC', now), 'problem')
    }
    assert.property(readTime({ date: '2027-03-02', time: '10:00' }, 'Berlin', now), 'problem')
  })

  test('all rows at once: sorted, each once, with the problems by row', ({ assert }) => {
    const { times, problems } = readTimes(
      [
        { date: '2027-03-03', time: '10:00' },
        { date: '2027-03-28', time: '02:30' },
        { date: '2027-03-02', time: '10:00' },
        { date: '2027-03-03', time: '10:00' },
      ],
      BERLIN,
      now
    )
    assert.deepEqual(
      times.map((at) => at.toISOString()),
      ['2027-03-02T09:00:00.000Z', '2027-03-03T09:00:00.000Z']
    )
    assert.deepEqual([...problems.keys()], [1])
  })
})

test.group('The place of a talk', () => {
  test('links are https and lead where they say', ({ assert }) => {
    assert.deepEqual(readPlace('link', ' https://meet.example/abc?pwd=1#x '), {
      place: 'https://meet.example/abc?pwd=1#x',
    })
    for (const link of [
      'http://meet.example/abc',
      'javascript:alert(1)',
      'data:text/html,x',
      'meet.example/abc',
      '//meet.example',
      'https://',
      'https:meet.example',
      'https://localhost/x',
      'https://meet.example@evil.example/x',
      'https://user:secret@meet.example/',
      'https://meet.example/a b',
      'https://meet.example/"onclick="x',
      'https://meet.example\\@evil.example',
      'Join: https://meet.example/abc',
      `https://meet.example/${'x'.repeat(TALK_PLACE_MAX)}`,
    ]) {
      assert.property(readPlace('link', link), 'problem', link)
    }
  })

  test('a line break in a link does not survive', ({ assert }) => {
    assert.property(readPlace('link', 'https://meet.example/a\r\nBcc: x@example.com'), 'problem')
  })

  test('phone numbers and addresses', ({ assert }) => {
    assert.deepEqual(readPlace('phone', '+49 (0)30 123-456'), { place: '+49 (0)30 123-456' })
    for (const phone of ['1234', 'call me', '+49 30 1234 ext', '1'.repeat(21)]) {
      assert.property(readPlace('phone', phone), 'problem', phone)
    }
    assert.deepEqual(readPlace('address', ' Main Street 1,\r\n 2nd floor\u0000 '), {
      place: 'Main Street 1, 2nd floor',
    })
    assert.property(readPlace('address', ' \n '), 'problem')
  })

  test('before a time is picked only the address is shown', ({ assert }) => {
    assert.notInclude(placeBefore('link', 'https://meet.example/abc'), 'meet.example')
    assert.notInclude(placeBefore('phone', '+49 30 1'), '+49')
    assert.include(placeBefore('address', 'Main Street 1'), 'Main Street 1')
  })
})

test.group('Where a talk stands', () => {
  const later = new Date(now.getTime() + 1)

  test('a booked talk is over when its time has passed', ({ assert }) => {
    const booked = { status: 'booked', applicationActive: true } as const
    assert.equal(talkState({ ...booked, endsAt: later }, now), 'booked')
    assert.equal(talkState({ ...booked, endsAt: now }, now), 'over')
    // Also for somebody who was hired in between.
    assert.equal(talkState({ ...booked, endsAt: later, applicationActive: false }, now), 'booked')
  })

  test('times on offer end with the application', ({ assert }) => {
    const open = { status: 'open', endsAt: null } as const
    assert.equal(talkState({ ...open, applicationActive: true }, now), 'open')
    assert.equal(talkState({ ...open, applicationActive: false }, now), 'cancelled')
  })

  test('a time is on offer until an hour before', ({ assert }) => {
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000)
    assert.isTrue(isAhead(at(TALK_LIMITS.leadMinutes), now))
    assert.isFalse(isAhead(at(TALK_LIMITS.leadMinutes - 1), now))
    assert.isFalse(isAhead(at(-5), now))
  })

  test('names in a sentence', ({ assert }) => {
    assert.equal(listNames([]), '')
    assert.equal(listNames(['Dana']), 'Dana')
    assert.equal(listNames(['Dana', 'Ravi', 'Mia']), 'Dana, Ravi and Mia')
  })
})
