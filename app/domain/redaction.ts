import type { Span } from '#domain/quotes'

/**
 * Takes the name and contact details of a person out of what they wrote,
 * before a model reads it. What was there can be found again, so that a
 * quote from the redacted text can be shown as it was written.
 */

export type Person = {
  /** All the ways the app knows their name. */
  names: string[]
  phones: string[]
}

export type Redacted = {
  text: string
  /** The words of the original at this place of the redacted text. */
  original: (span: Span) => string
}

const EMAIL = /[\p{L}\p{N}._%+'-]{1,64}@[\p{L}\p{N}.-]{1,255}\.\p{L}{2,24}/gu
const NUMBER = /\+?\(?\d[\d\s()./-]{5,30}\d/g

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')
const withoutAccents = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '')
const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function namePatterns(name: string): RegExp[] {
  const patterns: RegExp[] = []
  // Not inside other words. Scripts without capitals may have no spaces either.
  const spaced = /\p{Lu}|\p{Ll}/u.test(name)
  const wordPattern = (alternatives: string[], flags: string) => {
    const words = alternatives.sort((a, b) => b.length - a.length).join('|')
    return new RegExp(
      spaced ? `(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])` : `(?:${words})`,
      flags
    )
  }
  for (const spelling of new Set([name.normalize('NFC'), withoutAccents(name)])) {
    const parts = spelling
      .split(/[\s-]+/)
      .map((part) => part.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))
      .filter((part) => [...part].length >= 2)
    if (parts.length > 1) {
      // "Ana Pop", "POP, ANA" and the ana-pop of a link.
      const joined = (list: string[]) => list.map(escaped).join('[\\s.,_-]*')
      patterns.push(
        wordPattern([joined(parts), joined([parts.at(-1)!, ...parts.slice(0, -1)])], 'giu')
      )
    }
    // Short names are ordinary words too often ("will", "an", "de"), so those
    // are only taken out where they are written like a name.
    const long = parts.filter((part) => part.length >= 5)
    const short = parts.filter((part) => part.length < 5)
    if (long.length) patterns.push(wordPattern(long.map(escaped), 'giu'))
    if (short.length) {
      const forms = short.flatMap((part) => [
        capitalised(part),
        ...(part.length >= 3 ? [part.toUpperCase()] : []),
      ])
      patterns.push(wordPattern(forms.map(escaped), 'gu'))
    }
  }
  return patterns
}

const digitsOf = (text: string) => text.replace(/\D/g, '')

export function redactor(person: Person): (text: string) => Redacted {
  const names = person.names.flatMap(namePatterns)
  // The end of a number is the same with and without the country code.
  const phones = person.phones
    .map(digitsOf)
    .filter((digits) => digits.length >= 6)
    .map((digits) => digits.slice(-7))

  return (text) => {
    const found: Array<Span & { label: string }> = []
    const add = (pattern: RegExp, label: string, wanted = (_: string) => true) => {
      for (const match of text.matchAll(pattern)) {
        if (!wanted(match[0])) continue
        found.push({ start: match.index, end: match.index + match[0].length, label })
      }
    }
    add(EMAIL, '[email]')
    add(NUMBER, '[phone]', (number) => phones.some((end) => digitsOf(number).includes(end)))
    for (const pattern of names) add(pattern, '[name]')
    found.sort((a, b) => a.start - b.start || b.end - a.end)

    // Pieces of the redacted text, each with where it is from.
    const pieces: Array<{ at: Span; from: Span; replaced: boolean }> = []
    let out = ''
    let position = 0
    const push = (piece: string, from: Span, replaced: boolean) => {
      if (!piece) return
      pieces.push({ at: { start: out.length, end: out.length + piece.length }, from, replaced })
      out += piece
    }
    for (const { start, end, label } of found) {
      // Inside the one before, such as the name in an email address.
      if (end <= position) continue
      push(text.slice(position, start), { start: position, end: start }, false)
      push(label, { start: Math.max(start, position), end }, true)
      position = end
    }
    push(text.slice(position), { start: position, end: text.length }, false)

    return {
      text: out,
      original: ({ start, end }) => {
        const touched = pieces.filter((piece) => piece.at.start < end && piece.at.end > start)
        const first = touched.at(0)
        const last = touched.at(-1)
        if (!first || !last) return ''
        return text.slice(
          first.replaced ? first.from.start : first.from.start + start - first.at.start,
          last.replaced ? last.from.end : last.from.start + end - last.at.start
        )
      },
    }
  }
}
