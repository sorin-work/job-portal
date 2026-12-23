/**
 * The file that puts a talk into a calendar, as iCalendar (RFC 5545) with
 * the methods of RFC 5546. A program finds the entry again by its UID, and
 * takes a change or a cancellation if the SEQUENCE is higher than before.
 *
 * Times are in UTC, so the file needs no rules about summer time: every
 * calendar shows them in the zone of its owner.
 */

export type CalendarEvent = {
  /** REQUEST puts it in or changes it, CANCEL takes it out. */
  method: 'REQUEST' | 'CANCEL'
  uid: string
  sequence: number
  /** When this version was made. The same file again has the same. */
  stamp: Date
  from: Date
  to: Date
  summary: string
  description?: string
  location?: string
  url?: string
  organizer: { name: string; email: string }
  /** Whom the file is for. Others are not listed: it would hand out addresses. */
  attendee: { name: string; email: string }
}

export const CALENDAR_LINE_BYTES = 75

/** Everything below a space but line breaks and tabs; such a file is not valid. */
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g

/** A value of the type TEXT: no comma, semicolon or line break of its own. */
export function calendarText(value: string) {
  return value
    .replace(CONTROLS, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
}

/** A parameter in quotes. There is no way to write a quote inside of one. */
export function calendarParameter(value: string) {
  const text = value
    .replace(CONTROLS, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/"/g, "'")
  return `"${text}"`
}

/** An address as a mailto: URI, in which nothing can end the line or the value. */
function mailto(email: string) {
  const address = email.replace(/[^A-Za-z0-9.@_+\-!#$&'*/=?^`{|}~]/gu, encodeURIComponent)
  return `mailto:${address}`
}

/** 20270302T090000Z */
export function calendarTime(at: Date) {
  return at
    .toISOString()
    .replace(/\.\d{3}/, '')
    .replace(/[-:]/g, '')
}

/**
 * No line is longer than 75 bytes. The rest goes to the next one, after a
 * space, and no character is cut in the middle.
 */
export function foldLine(line: string): string {
  const lines: string[] = []
  let current = ''
  let bytes = 0
  for (const character of line) {
    const size = new TextEncoder().encode(character).length
    if (bytes + size > CALENDAR_LINE_BYTES) {
      lines.push(current)
      current = ' '
      bytes = 1
    }
    current += character
    bytes += size
  }
  return [...lines, current].join('\r\n')
}

export function calendarFile(event: CalendarEvent): string {
  const { method, organizer, attendee } = event
  const cancelled = method === 'CANCEL'
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//job-portal//Talks//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${calendarText(event.uid)}`,
    `SEQUENCE:${event.sequence}`,
    `DTSTAMP:${calendarTime(event.stamp)}`,
    `DTSTART:${calendarTime(event.from)}`,
    `DTEND:${calendarTime(event.to)}`,
    `SUMMARY:${calendarText(event.summary)}`,
    event.description ? `DESCRIPTION:${calendarText(event.description)}` : null,
    event.location ? `LOCATION:${calendarText(event.location)}` : null,
    // Ours only, never one that somebody typed.
    event.url ? `URL:${event.url.replace(/[\r\n]/g, '')}` : null,
    `ORGANIZER;CN=${calendarParameter(organizer.name)}:${mailto(organizer.email)}`,
    // Accepted already, and no answer wanted: it would go to a mailbox that
    // nobody reads.
    `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE;CN=${calendarParameter(attendee.name)}:${mailto(attendee.email)}`,
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    // Colleagues at the present job may see the calendar.
    'CLASS:PRIVATE',
    'TRANSP:OPAQUE',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return lines
    .filter((line) => line !== null)
    .map((line) => `${foldLine(line)}\r\n`)
    .join('')
}
