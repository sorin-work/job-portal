/**
 * Finding a quote in the text it is said to come from. A model that invents
 * its reasons cannot give a quote that is really there, so this decides
 * whether a score has any evidence.
 *
 * White space, case, the kind of quotation marks and an ellipsis may differ.
 * The words may not.
 */

/** A part of the text: `text.slice(start, end)`. */
export type Span = { start: number; end: number }

type Folded = {
  text: string
  /** For each place in the folded text, the piece of the original it is from. */
  from: Span[]
}

const QUOTE_MARKS = /["“”„‟«»「」『』'‘’‚‛‹›`´′″]/u
/** Written without spaces, or with much meaning in few characters. */
const DENSE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const LETTER = /[\p{L}\p{N}]/u

function foldPiece(piece: string): string {
  if (QUOTE_MARKS.test(piece)) return "'"
  return piece
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\p{Cf}/gu, '')
    .replace(/\s/g, ' ')
    .replace(/\u2010/g, '-')
}

/** The text as it is compared, with the way back to the original. */
function fold(original: string): Folded {
  const from: Span[] = []
  let text = ''
  // A letter with its accents is one piece: they may be written as one
  // character or as several.
  for (const match of original.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const span = { start: match.index, end: match.index + match[0].length }
    for (const unit of foldPiece(match[0]).split('')) {
      if (unit === ' ' && (text === '' || text.endsWith(' '))) continue
      text += unit
      from.push(span)
    }
  }
  return { text, from }
}

const EDGE = String.raw`(?:[\s'.,;:!?]|\[\.{3,}\]|\(\.{3,}\))+`
const EDGES = new RegExp(`^${EDGE}|${EDGE}$`, 'g')
const ELLIPSIS = /\s*(?:\[\.{3,}\]|\(\.{3,}\)|\.{3,})\s*/

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'-]*/gu)?.length ?? 0
const countOf = (text: string, kind: RegExp) => [...text].filter((char) => kind.test(char)).length

/** "the" is in every answer. Three words with some length to them say something. */
function longEnough(folded: string) {
  return countOf(folded, DENSE) >= 6 || (wordsIn(folded) >= 3 && countOf(folded, LETTER) >= 12)
}

/**
 * Whether the match stops in the middle of a word or a number: "able to" is
 * not in "unable to", "I can" not in "I can't" and "900" not in "900,000".
 */
function cutsWord(text: string, start: number, end: number) {
  const [first, last] = [text[start], text[end - 1]]
  const [before, after] = [text.slice(Math.max(0, start - 2), start), text.slice(end, end + 2)]
  const joins = (a: string, b: string) =>
    LETTER.test(a) && LETTER.test(b) && !DENSE.test(a) && !DENSE.test(b)
  return (
    joins(before.slice(-1), first) ||
    joins(last, after.slice(0, 1)) ||
    (LETTER.test(first) && /[\p{L}\p{N}]-$/u.test(before)) ||
    (LETTER.test(last) && /^['-][\p{L}\p{N}]/u.test(after)) ||
    (/\d/.test(first) && /\d[.,]$/.test(before)) ||
    (/\d/.test(last) && /^[.,]\d/.test(after))
  )
}

function findFrom(text: string, wanted: string, position: number): Span | null {
  for (let at = text.indexOf(wanted, position); at !== -1; at = text.indexOf(wanted, at + 1)) {
    if (!cutsWord(text, at, at + wanted.length)) return { start: at, end: at + wanted.length }
  }
  return null
}

/**
 * Where the quote is in the text, or null when it is not or when it is too
 * short to say anything. A quote with "..." in the middle has several parts,
 * which have to be there in the same order.
 */
export function findQuote(quote: string, original: string): Span[] | null {
  const wanted = fold(quote).text.replace(EDGES, '')
  if (!longEnough(wanted)) return null
  const { text, from } = fold(original)
  const back = ({ start, end }: Span): Span => ({
    start: from[start].start,
    end: from[end - 1].end,
  })

  const whole = findFrom(text, wanted, 0)
  if (whole) return [back(whole)]

  const parts = wanted.split(ELLIPSIS).map((part) => part.replace(EDGES, ''))
  if (parts.length < 2) return null
  const spans: Span[] = []
  let position = 0
  for (const part of parts) {
    // Single words picked from here and there make any sentence.
    if (wordsIn(part) < 2 && countOf(part, DENSE) < 4) return null
    const found = findFrom(text, part, position)
    if (!found) return null
    spans.push(back(found))
    position = found.end
  }
  return spans
}
