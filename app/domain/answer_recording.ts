/**
 * What the browser notes while somebody writes an answer: when the first text
 * came, which part of the text was pasted, and how often the page was left.
 * It runs in the candidate's page. The text itself is looked at there to tell
 * pasted from written, and only numbers are sent.
 *
 * Wherever it is not clear what happened, this counts less, not more. Text
 * from dictation, an input method, autocorrect or a word suggestion comes in
 * as large pieces too, but the browser does not call it pasted, so neither
 * does this.
 */

/** Shorter absences are not counted: a notification, or the window of a screen reader. */
export const AWAY_SECONDS = 5

/** From (inclusive) and to (exclusive), as places in the text. */
export type Span = [from: number, to: number]

/** Times are milliseconds of the browser's clock and only compared with each other. */
export type Recording = {
  openedAt: number
  firstTextAt: number | null
  /** The parts of the text that were pasted, in order and without overlaps. */
  pasted: Span[]
  /** Length of the text this is about, to notice when it belongs to another one. */
  length: number
  away: number
  leftAt: number | null
}

/** What is sent with an answer. Null is "not known". */
export type BrowserSignals = {
  firstTextSeconds: number | null
  pastedCharacters: number | null
  timesAway: number | null
}

export function newRecording(now: number): Recording {
  return { openedAt: now, firstTextAt: null, pasted: [], length: 0, away: 0, leftAt: null }
}

type Edit = { from: number; removed: number; added: number }

/**
 * What one input event did to the text. The cursor stands behind what was
 * added, which tells apart where in "aaaa" another "a" went.
 */
export function editBetween(before: string, after: string, cursor: number): Edit {
  let tail = after.length - cursor
  if (tail < 0 || tail > before.length || !before.endsWith(after.slice(cursor))) tail = 0
  const shorter = Math.min(before.length, after.length)
  let from = 0
  while (from < shorter - tail && before[from] === after[from]) from++
  while (
    tail < shorter - from &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++
  }
  return { from, removed: before.length - tail - from, added: after.length - tail - from }
}

function joined(spans: Span[]): Span[] {
  const out: Span[] = []
  for (const [from, to] of spans.filter((span) => span[1] > span[0]).sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}

/** The marks inside a part of the text, counted from where that part begins. */
export function marksWithin(spans: Span[], from: number, to: number): Span[] {
  return joined(spans.map(([a, b]) => [Math.max(a, from) - from, Math.min(b, to) - from]))
}

/**
 * The recording after a change of the text. `marks` are the pasted parts of
 * what was added, given what it was; without them nothing of it was pasted.
 */
export function afterEdit(
  recording: Recording,
  text: { before: string; after: string; cursor: number },
  now: number,
  marks: (added: string) => Span[] = () => []
): Recording {
  const { from, removed, added } = editBetween(text.before, text.after, text.cursor)
  const end = from + removed
  const pasted: Span[] = []
  for (const [a, b] of recording.pasted) {
    pasted.push([a, Math.min(b, from)])
    pasted.push([Math.max(a, end) + added - removed, b + added - removed])
  }
  for (const [a, b] of added > 0 ? marks(text.after.slice(from, from + added)) : []) {
    pasted.push([from + a, from + Math.min(b, added)])
  }
  return {
    ...recording,
    firstTextAt: recording.firstTextAt ?? (added > 0 ? now : null),
    pasted: joined(pasted),
    length: text.after.length,
  }
}

/**
 * What of a pasted text is new. Moving one's own sentences around and quoting
 * the question are not: they keep the marks they had, or get none.
 */
export function marksOfPaste(
  added: string,
  own: { copied: { text: string; marks: Span[] } | null; question: string }
): Span[] {
  if (own.copied?.text === added) return own.copied.marks
  if (own.question.includes(added.trim())) return []
  return [[0, added.length]]
}

/** Whether the page is in front, looked at whenever that may have changed. */
export function afterLook(recording: Recording, inFront: boolean, now: number): Recording {
  if (!inFront) return recording.leftAt === null ? { ...recording, leftAt: now } : recording
  if (recording.leftAt === null) return recording
  return { ...recording, away: recording.away + countsAsAway(recording, now), leftAt: null }
}

function countsAsAway({ leftAt }: Recording, now: number) {
  return leftAt !== null && now - leftAt >= AWAY_SECONDS * 1000 ? 1 : 0
}

/** The numbers for an answer, which is sent without the white space around it. */
export function signalsFrom(recording: Recording, text: string, now: number): BrowserSignals {
  const { openedAt, firstTextAt, pasted, length } = recording
  const start = text.length - text.trimStart().length
  const parts = marksWithin(pasted, start, start + text.trim().length)
  return {
    firstTextSeconds:
      firstTextAt === null ? null : Math.max(0, Math.round((firstTextAt - openedAt) / 1000)),
    pastedCharacters:
      length === text.length ? parts.reduce((sum, [from, to]) => sum + to - from, 0) : null,
    timesAway: recording.away + countsAsAway(recording, now),
  }
}

/**
 * A recording that was kept while the page was reloaded. Null when it cannot
 * be read or is about another text: then nothing is known about this one.
 */
export function readRecording(stored: string, text: string): Recording | null {
  try {
    const value = JSON.parse(stored) as Recording
    const time = (at: unknown) => at === null || Number.isFinite(at)
    const usable =
      Number.isFinite(value.openedAt) &&
      time(value.firstTextAt) &&
      time(value.leftAt) &&
      Number.isInteger(value.away) &&
      value.length === text.length &&
      Array.isArray(value.pasted) &&
      value.pasted.every((span) => Array.isArray(span) && span.every(Number.isInteger))
    return usable ? value : null
  } catch {
    return null
  }
}
