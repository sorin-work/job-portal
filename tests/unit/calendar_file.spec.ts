import { test } from '@japa/runner'
import {
  CALENDAR_LINE_BYTES,
  calendarFile,
  calendarParameter,
  calendarText,
  calendarTime,
  foldLine,
  type CalendarEvent,
} from '#domain/calendar_file'

const event: CalendarEvent = {
  method: 'REQUEST',
  uid: '0b4f3e0a-9a6d-4d2f-8f7b-1f0d5f1c2a3b',
  sequence: 0,
  stamp: new Date('2027-02-01T08:15:30.987Z'),
  from: new Date('2027-03-02T09:00:00Z'),
  to: new Date('2027-03-02T09:30:00Z'),
  summary: 'Talk with Acme: Backend Developer',
  organizer: { name: 'job-portal', email: 'jobs@example.com' },
  attendee: { name: 'Casey Candidate', email: 'casey@example.com' },
}

/** What a program reads: unfolded lines, each a name and a value. */
function read(file: string) {
  return file.replace(/\r\n /g, '').split('\r\n').filter(Boolean)
}
const valueOf = (file: string, name: string) =>
  read(file)
    .find((line) => line.startsWith(`${name}:`) || line.startsWith(`${name};`))
    ?.replace(/^[A-Z-]+:/, '')

const unescaped = (value: string) =>
  value.replace(/\\([\\;,nN])/g, (_, c) => (c.toLowerCase() === 'n' ? '\n' : c))

test.group('Calendar file', () => {
  test('a request, line by line', ({ assert }) => {
    assert.deepEqual(
      read(
        calendarFile({
          ...event,
          location: 'https://meet.example/abc',
          url: 'https://x.example/talks/1',
        })
      ),
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//job-portal//Talks//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:REQUEST',
        'BEGIN:VEVENT',
        'UID:0b4f3e0a-9a6d-4d2f-8f7b-1f0d5f1c2a3b',
        'SEQUENCE:0',
        'DTSTAMP:20270201T081530Z',
        'DTSTART:20270302T090000Z',
        'DTEND:20270302T093000Z',
        'SUMMARY:Talk with Acme: Backend Developer',
        'LOCATION:https://meet.example/abc',
        'URL:https://x.example/talks/1',
        'ORGANIZER;CN="job-portal":mailto:jobs@example.com',
        'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE;CN="Casey Candidate":mailto:casey@example.com',
        'STATUS:CONFIRMED',
        'CLASS:PRIVATE',
        'TRANSP:OPAQUE',
        'END:VEVENT',
        'END:VCALENDAR',
      ]
    )
  })

  test('every line ends with CR and LF, also the last', ({ assert }) => {
    const file = calendarFile({ ...event, description: 'one\ntwo\r\nthree' })
    assert.isTrue(file.endsWith('END:VCALENDAR\r\n'))
    assert.notMatch(file.replace(/\r\n/g, ''), /[\r\n]/)
  })

  test('a cancellation has the UID of the request and says so twice', ({ assert }) => {
    const file = calendarFile({ ...event, method: 'CANCEL', sequence: 3 })
    assert.equal(valueOf(file, 'METHOD'), 'CANCEL')
    assert.equal(valueOf(file, 'STATUS'), 'CANCELLED')
    assert.equal(valueOf(file, 'SEQUENCE'), '3')
    assert.equal(valueOf(file, 'UID'), event.uid)
  })

  test('text is escaped, and comes back as it was', ({ assert }) => {
    const text = 'Room 4; ask for Dana, or ring\nC:\\temp \\n'
    assert.equal(calendarText(text), 'Room 4\\; ask for Dana\\, or ring\\nC:\\\\temp \\\\n')
    const file = calendarFile({ ...event, location: text })
    assert.equal(unescaped(valueOf(file, 'LOCATION')!), text)
  })

  test('nothing somebody typed becomes a line of its own', ({ assert }) => {
    const nasty =
      'Lobby\r\nEND:VEVENT\nBEGIN:VEVENT\rATTACH:https://evil.example\u2028\u0085X-A:1\u0000\u0007'
    const file = calendarFile({
      ...event,
      summary: nasty,
      location: nasty,
      description: nasty,
      url: `https://x.example/\r\nATTACH:1`,
      organizer: { name: nasty, email: 'jobs@example.com\r\nATTACH:1' },
      attendee: { name: `"${nasty}";CN=x:`, email: 'casey@example.com\r\nATTACH:1' },
    })
    const lines = read(file)
    assert.lengthOf(lines, 22)
    assert.lengthOf(
      lines.filter((line) => /^(BEGIN|END):VEVENT$/.test(line)),
      2
    )
    assert.lengthOf(
      lines.filter((line) => /^(ATTACH|X-A)/.test(line)),
      0
    )
    // eslint-disable-next-line no-control-regex
    assert.notMatch(file.replace(/\r\n/g, ''), /[\u0000-\u001f]/)
  })

  test('names in quotes cannot leave them', ({ assert }) => {
    assert.equal(calendarParameter('Anna "Ann" O;Neil: x,\ny'), `"Anna 'Ann' O;Neil: x, y"`)
    const line = read(
      calendarFile({ ...event, attendee: { name: 'A"B', email: 'a@b.example' } })
    ).find((item) => item.startsWith('ATTENDEE'))!
    assert.lengthOf(line.match(/"/g)!, 2)
  })

  test('addresses keep what belongs in them', ({ assert }) => {
    const to = (email: string) =>
      valueOf(calendarFile({ ...event, attendee: { name: 'A', email } }), 'ATTENDEE')!.split(
        ':mailto:'
      )[1]
    assert.equal(to("casey.o'neil+jobs@example.com"), "casey.o'neil+jobs@example.com")
    assert.equal(to('a b;c@example.com'), 'a%20b%3Bc@example.com')
  })

  test('times are in UTC, without fractions', ({ assert }) => {
    assert.equal(calendarTime(new Date('2027-12-31T23:59:59.999Z')), '20271231T235959Z')
  })
})

test.group('Folding', () => {
  const bytes = (text: string) => new TextEncoder().encode(text).length

  test('75 bytes stay, one more goes to the next line', ({ assert }) => {
    const line = `SUMMARY:${'x'.repeat(CALENDAR_LINE_BYTES - 8)}`
    assert.equal(foldLine(line), line)
    assert.equal(foldLine(`${line}y`), `${line}\r\n y`)
  })

  test('no line is too long and no character is cut, whatever the script', ({ assert }) => {
    for (const text of [
      'x'.repeat(500),
      'ä'.repeat(300),
      '面接の予定'.repeat(60),
      '👩‍💻🎉'.repeat(50),
    ]) {
      for (const shift of ['', 'a', 'ab', 'abc']) {
        const line = `DESCRIPTION:${shift}${text}`
        const folded = foldLine(line)
        for (const part of folded.split('\r\n')) {
          assert.isAtMost(bytes(part), CALENDAR_LINE_BYTES)
          assert.notInclude(part, '\ufffd')
          assert.equal(Buffer.from(part, 'utf8').toString('utf8'), part)
        }
        assert.equal(folded.replace(/\r\n /g, ''), line)
      }
    }
  })

  test('a space at the fold is kept', ({ assert }) => {
    const line = `SUMMARY:${'x'.repeat(66)} ${'y'.repeat(80)}`
    assert.equal(foldLine(line).replace(/\r\n /g, ''), line)
  })

  test('the whole file is folded', ({ assert }) => {
    const file = calendarFile({
      ...event,
      summary: 'Gespräch über '.repeat(20),
      attendee: { name: 'Ł'.repeat(120), email: `${'a'.repeat(60)}@${'b'.repeat(60)}.example` },
    })
    for (const line of file.split('\r\n')) assert.isAtMost(bytes(line), CALENDAR_LINE_BYTES)
  })
})
