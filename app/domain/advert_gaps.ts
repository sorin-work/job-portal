/**
 * A gap is a place where an advert still misses a fact: "[salary range]".
 * Drafts leave them instead of guessing, and an advert with one cannot be
 * published.
 *
 * Adverts are full of other square brackets: links, footnotes, "[m/f/d]",
 * "[remote]". So a bracket counts only when all its words name facts
 * without giving one, or when it says itself that something is missing
 * ("[fill in: ...]", "[TBD]"). Drafts are rewritten to one of these two forms.
 */

/** Words that are a gap on their own. */
const FACTS = new Set(
  (
    'salary compensation remuneration wage benefits perks location city address company employer ' +
    'name date amount number year currency'
  ).split(' ')
)

/** Words that need another one next to them: "[team size]", but not "[team]". */
const HALF_FACTS = new Set(
  (
    'pay rate team office department industry country region manager contact email phone website ' +
    'url budget bonus deadline schedule hours days weeks months years duration holiday vacation ' +
    'role job product headcount employees'
  ).split(' ')
)

/** Words that may stand around those. */
const FILLERS = new Set(
  (
    'a an the your our my of and or for in to per from with range band level size type kind title ' +
    'details detail info information package amount policy period start starting end ' +
    'closing application working work person people total exact here'
  ).split(' ')
)

const SAYS_SO =
  /^(?:(?:fill in|fill|insert|add|enter|specify|to do|todo|missing|placeholder)(?:\s*:|\s+)\s*\S|(?:tbd|tbc|tba|todo|to be (?:defined|confirmed|decided|announced|added))\b)/i

export function namesGap(inside: string): boolean {
  const text = inside.replace(/[*_`\\]/g, '').trim()
  if (text.length > 120) return false
  if (SAYS_SO.test(text)) return true
  if (/\d/.test(text)) return false
  const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? []
  if (words.length === 0 || words.length > 8) return false
  if (!words.every((word) => FACTS.has(word) || HALF_FACTS.has(word) || FILLERS.has(word))) {
    return false
  }
  return (
    words.some((word) => FACTS.has(word)) ||
    (words.length > 1 && words.some((word) => HALF_FACTS.has(word)))
  )
}

/** What follows the "[text]" of a link: "(address)" or '(address "title")'. */
export const LINK_TARGET =
  /^\(\s*(<[^<>\n]*>|(?:[^\s()]|\([^\s()]*\))*)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/

function withoutCode(text: string) {
  return text
    .replace(/^ {0,3}(```|~~~)[\s\S]*?(?:^ {0,3}\1.*$|(?![\s\S]))/gm, '')
    .replace(/(`+)(?!`)[^\n]*?[^`]\1(?!`)/g, '')
}

/**
 * The gaps in a Markdown text, as written, each once.
 */
export function findGaps(markdown: string): string[] {
  const text = withoutCode(markdown.replace(/\r\n?/g, '\n')).replace(/\\([[\]])/g, '$1')
  const found = new Map<string, string>()

  for (const match of text.matchAll(/\[([^[\]\n]{1,200})\]/g)) {
    const [whole, inside] = match
    if (!namesGap(inside)) continue
    const before = text.slice(text.lastIndexOf('\n', match.index) + 1, match.index)
    const after = text.slice(match.index + whole.length, match.index + whole.length + 2000)
    // Images, "list[number]", the second half of "[text][number]".
    if (/[!\]\p{L}\p{N}]$/u.test(before)) continue
    if (LINK_TARGET.test(after) || after.startsWith('[')) continue
    // "[Location]: Berlin", and "[Benefits]" on its own line above a list,
    // are how some people write headings.
    const startsLine = /^[ \t>*_]*$/.test(before)
    const isCapital = /^\p{Lu}/u.test(inside.trim())
    if (startsLine && isCapital && /^[*_]*\s?:/.test(after)) continue
    // The address of a "[text][reference]" further up.
    if (startsLine && /^:\s*(?:<|\w+:\/\/|mailto:|\/|#)/.test(after)) continue
    const above = /^[*_ \t]*\n(\s*\n)?\s*[^\s#[]/.exec(after)
    const isHeading = above && (above[1] === undefined || !/\s/.test(inside.trim()))
    if (startsLine && isCapital && isHeading) continue
    const gap = `[${inside.replace(/\s+/g, ' ').trim()}]`
    if (!found.has(gap.toLowerCase())) found.set(gap.toLowerCase(), gap)
  }
  return [...found.values()]
}

/** The parts of an advert that everyone can read. */
export type AdvertText = {
  title: string
  description: string
  location?: string | null
  client?: string | null
  tags?: string[]
  questions?: Array<{ prompt: string }>
}

export function gapsInAdvert(advert: AdvertText): string[] {
  const parts = [
    advert.title,
    advert.location ?? '',
    advert.client ?? '',
    advert.description,
    ...(advert.tags ?? []),
    ...(advert.questions ?? []).map((question) => question.prompt),
  ]
  const found = new Map<string, string>()
  for (const gap of parts.flatMap(findGaps)) {
    if (!found.has(gap.toLowerCase())) found.set(gap.toLowerCase(), gap)
  }
  return [...found.values()]
}

/**
 * The gaps an edit brings in. An advert that is already public keeps what
 * it had, so a typo in it can still be corrected.
 */
export function newGaps(before: AdvertText, after: AdvertText): string[] {
  const known = new Set(gapsInAdvert(before).map((gap) => gap.toLowerCase()))
  return gapsInAdvert(after).filter((gap) => !known.has(gap.toLowerCase()))
}

export function listGaps(gaps: string[], max = 5): string {
  const shown = gaps.slice(0, max).join(', ')
  return gaps.length > max ? `${shown} and ${gaps.length - max} more` : shown
}

export function gapsMessage(gaps: string[]): string {
  return (
    `This advert still has gaps: ${listGaps(gaps)}. Fill them in or delete them first. ` +
    'If the text is meant to stay as it is, use round brackets.'
  )
}
