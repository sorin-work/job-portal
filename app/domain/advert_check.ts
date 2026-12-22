import { LINK_TARGET } from './advert_gaps.js'
import { shorten } from './llm.js'

/**
 * Remarks of a model on an advert. Each has to be about a sentence that is
 * really there; what a model misquotes or makes up is dropped.
 */

export const REMARK_KINDS = {
  unclear: 'Unclear',
  wish_list: 'Long wish list',
  wording: 'Wording',
  other: 'Remark',
} as const
export type RemarkKind = keyof typeof REMARK_KINDS

export type AdvertRemark = {
  /** The sentence as the advert has it, without the Markdown signs. */
  quote: string
  kind: RemarkKind
  comment: string
  suggestion: string | null
}

export type CheckedAdvert = { title: string; description: string; questions: string[] }

const MAX_REMARKS = 12
const SHORTEST_QUOTE = 4

/**
 * A text without Markdown signs and in one spelling of quotes and spaces,
 * with the place every character came from.
 */
function flatten(text: string) {
  let flat = ''
  const from: number[] = []
  const add = (chars: string, index: number) => {
    for (const char of chars.normalize('NFKC').toLowerCase()) {
      const plain = /\s/.test(char) ? ' ' : (SAME_SIGN[char] ?? char)
      if (plain === ' ' && (flat === '' || flat.endsWith(' '))) continue
      flat += plain
      for (let i = 0; i < plain.length; i++) from.push(index)
    }
  }

  let lineStart = true
  for (let i = 0; i < text.length;) {
    if (lineStart) {
      lineStart = false
      const signs = /^[ \t>]*(?:(?:[-*+]|\d{1,3}[.)]|#{1,6})[ \t]+)*/.exec(
        text.slice(i, i + 200)
      )![0]
      if (signs) {
        add(' ', i)
        i += signs.length
        continue
      }
    }
    const char = String.fromCodePoint(text.codePointAt(i)!)
    if (char === ']') {
      i += 1 + (LINK_TARGET.exec(text.slice(i + 1, i + 2000))?.[0].length ?? 0)
      continue
    }
    if (char === '\n') lineStart = true
    if (!'*_`~\\['.includes(char)) add(char, i)
    i += char.length
  }
  return { flat, from }
}

const SAME_SIGN: Record<string, string> = {
  '“': '"',
  '”': '"',
  '„': '"',
  '«': '"',
  '»': '"',
  '’': "'",
  '‘': "'",
  '–': '-',
  '—': '-',
  '‑': '-',
}

/** Where a quote is in a text, or null. "First part ... last part" is fine. */
function locate(text: string, quote: string): { start: number; end: number } | null {
  const { flat, from } = flatten(text)
  const pieces = flatten(quote)
    .flat.split(/\s?(?:…|\.{3,})\s?/)
    .map((piece) => piece.replace(/^["'\s]+|["'\s]+$/g, ''))
    .filter(Boolean)
  if (pieces.length === 0 || pieces.join('').length < SHORTEST_QUOTE) return null

  let start = -1
  let end = 0
  for (const piece of pieces) {
    const at = findWords(flat, piece, end)
    if (at === -1) return null
    if (start === -1) start = at
    end = at + piece.length
  }
  return { start: from[start], end: from[end - 1] + 1 }
}

/** Whole words only, so that "able" is not found in "table". */
function findWords(text: string, words: string, from: number) {
  const isLetter = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char)
  for (let at = text.indexOf(words, from); at !== -1; at = text.indexOf(words, at + 1)) {
    const cutsStart = isLetter(text[at - 1]) && isLetter(words[0])
    const cutsEnd = isLetter(text[at + words.length]) && isLetter(words.at(-1))
    if (!cutsStart && !cutsEnd) return at
  }
  return -1
}

/** The whole sentence or list item around a quote, readable. */
export function sentenceAround(text: string, quote: string): string | null {
  const found = locate(text, quote)
  if (!found) return null
  const before = text.slice(0, found.start)
  const lineStart = before.lastIndexOf('\n') + 1
  const sentenceEnds = [
    ...before.slice(lineStart).matchAll(/(?<!\b(?:e\.g|i\.e))[.!?]["')*_]*\s+/g),
  ]
  const last = sentenceEnds.at(-1)
  const start = last ? lineStart + last.index + last[0].length : lineStart

  const rest = text.slice(found.end)
  const ended = /[.!?]\s*$/.test(text.slice(found.start, found.end))
  const next = ended ? 0 : rest.search(/(?<!\b(?:e\.g|i\.e))[.!?](?=["')*_]*(?:\s|$))|\n/)
  const end =
    next === -1 ? text.length : found.end + next + (/[.!?]/.test(rest[next]) && !ended ? 1 : 0)
  return readable(text.slice(start, end))
}

function readable(markdown: string) {
  return markdown
    .replace(/^[ \t>]*(?:(?:[-*+]|\d{1,3}[.)]|#{1,6})[ \t]+)+/gm, '')
    .replace(/!?\[([^[\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/[*`~\\]|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function sentenceIn(advert: CheckedAdvert, quote: string): string | null {
  for (const text of [advert.description, advert.title, ...advert.questions]) {
    const sentence = sentenceAround(text, quote)
    if (sentence) return sentence
  }
  return null
}

/** Whether the sentence of a remark is still there after some editing. */
export function stillSays(advert: CheckedAdvert, quote: string) {
  return [advert.description, advert.title, ...advert.questions].some(
    (text) => locate(text, quote) !== null
  )
}

export function tidyRemarks(answer: unknown, advert: CheckedAdvert) {
  const remarks = new Map<string, AdvertRemark>()
  let dropped = 0
  for (const item of Array.isArray(answer) ? answer : []) {
    const given = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>
    const comment = typeof given.comment === 'string' ? shorten(given.comment, 600) : ''
    const quote = typeof given.quote === 'string' ? sentenceIn(advert, given.quote) : null
    if (!quote || !comment) {
      dropped++
      continue
    }
    const kind = Object.keys(REMARK_KINDS).includes(String(given.kind))
      ? (given.kind as RemarkKind)
      : 'other'
    const suggestion =
      typeof given.suggestion === 'string' && given.suggestion.trim()
        ? shorten(given.suggestion, 600)
        : null
    remarks.set(`${kind} ${quote}`, { quote, kind, comment, suggestion })
  }
  return { remarks: [...remarks.values()].slice(0, MAX_REMARKS), dropped }
}
