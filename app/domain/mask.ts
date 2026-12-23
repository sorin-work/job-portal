/**
 * Takes contact details and names out of text that people wrote themselves,
 * before a company that they have not said yes to reads it. It finds the
 * obvious ones, not everything: a nickname or "the bike shop on our square"
 * stays, which is why the candidate reads the result before switching on.
 */

export const REMOVED = '[removed]'

const EMAIL = /(?<![\p{L}\p{N}_.+-])[\p{L}\p{N}_.+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
/** "casey (at) example (dot) com" */
const SPELLED_EMAIL =
  /(?<![\w.+-])[\w.+-]+ ?[([{] ?at ?[)\]}] ?[\w-]+(?:(?:\.| ?[([{] ?dot ?[)\]}] ?)[\w-]+)+/gi
const URL = /(?:\bhttps?:\/\/|\bwww\.)[^\s<>"]+/gi
/** Only lower case, or "ASP.NET" and a sentence without a space would count. */
const DOMAIN =
  /(?<![\p{L}\p{N}.-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:com|org|net|io|dev|me|eu|co|ai|app|info|biz|tech|xyz|design|page|site|online|blog|cv|link|de|nl|uk|ro|fr|es|it|pt|be|ch|at|pl|se|no|dk|fi|ie|us|ca|au|in|br|cz|hu|gr|bg|hr|sk|si|lt|lv|ee|lu)(?![\p{L}\p{N}-])(?:\/[^\s<>"]*)?/gu
const NOT_A_SITE = new Set(['socket.io', 'draw.io', 'asp.net', 'ado.net', 'ml.net', 'vb.net'])
/** "@casey", but not "@angular/core". */
const HANDLE = /(?<![\p{L}\p{N}_@/])@[\w.-]{2,}(?![\w.-]*\/)/gu
const DIGITS = /(?<![\p{L}\p{N}])(?:\+ ?)?\(?\d[\d ().\/-]{5,}\d(?![\p{L}\p{N}])/gu

/**
 * Whether a text sends its reader to a website. An email address does not
 * count. Capitals do not hide one here, other than in `maskPersonal`: this is
 * for refusing a short text, whose writer can put it differently.
 */
export function hasWebAddress(text: string) {
  const rest = text
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .toLowerCase()
    .replace(EMAIL, ' ')
  if (/[a-z][a-z0-9+.-]*:\/\/|\bwww\./.test(rest)) return true
  return (rest.match(DOMAIN) ?? []).some((site) => !NOT_A_SITE.has(site))
}

const digitsOf = (text: string) => text.replace(/\D/g, '')

function looksLikePhone(text: string, ownPhone: string) {
  const digits = digitsOf(text)
  if (ownPhone.length >= 7 && digits.endsWith(ownPhone.slice(-7))) return true
  // Years, dates, amounts and IP addresses also have many digits.
  const groups = text.match(/\d+/g) ?? []
  const isYear = (group: string) => /^(?:19|20)\d{2}$/.test(group)
  if (groups.some(isYear) && groups.every((group) => isYear(group) || group.length <= 2))
    return false
  if (/^\d{1,3}(?:[ .]\d{3})*[ .]000$/.test(text)) return false
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(text)) return false
  if (text.startsWith('+')) return digits.length >= 7
  return digits.length >= (digits.startsWith('0') ? 8 : 9)
}

function fold(word: string) {
  return word.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

const wordsOf = (text: string) => text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

/** Parts of names that are ordinary words when they stand alone. */
const PARTICLES = new Set('de da do di du van von der den del la le el al bin ben'.split(' '))

/**
 * Removes names. One of several words is found in any spelling of case; a
 * single word only with a capital, or somebody called Will or Mark would
 * lose half their sentences.
 */
function maskNames(text: string, names: string[]) {
  const phrases = names
    .map((name) => wordsOf(name).map(fold))
    .filter((words) => words.length > 0)
    .sort((a, b) => b.length - a.length)
  if (!phrases.length) return text

  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((match) => ({
    folded: fold(match[0]),
    capital: match[0][0] !== match[0][0].toLowerCase() || match[0] === match[0].toUpperCase(),
    from: match.index,
    to: match.index + match[0].length,
  }))
  const found = (at: number) =>
    phrases.find(
      (phrase) =>
        (phrase.length > 1 || words[at].capital) &&
        phrase.every(
          (word, i) =>
            words[at + i]?.folded === word &&
            (i === 0 || /^[^\n]{0,3}$/.test(text.slice(words[at + i - 1].to, words[at + i].from)))
        )
    )

  let out = ''
  let done = 0
  for (let at = 0; at < words.length; at++) {
    const phrase = found(at)
    if (!phrase) continue
    const last = at + phrase.length - 1
    out += text.slice(done, words[at].from) + REMOVED
    done = words[last].to
    at = last
  }
  return out + text.slice(done)
}

export type Person = {
  fullName: string
  phone: string | null
  /** Other names to take out, such as companies and places. */
  alsoRemove?: string[]
  /** For short labels: "Julia" is also a language. */
  wholeNameOnly?: boolean
}

export function maskPersonal(text: string, person: Person): string {
  const ownPhone = digitsOf(person.phone ?? '')
  const nameParts = person.wholeNameOnly
    ? []
    : wordsOf(person.fullName).filter((part) => part.length > 1 && !PARTICLES.has(fold(part)))
  const masked = text
    // Full-width letters and invisible characters would hide an address.
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(EMAIL, REMOVED)
    .replace(SPELLED_EMAIL, REMOVED)
    .replace(URL, REMOVED)
    .replace(DOMAIN, (site) => (NOT_A_SITE.has(site.toLowerCase()) ? site : REMOVED))
    .replace(HANDLE, REMOVED)
    .replace(DIGITS, (number) => (looksLikePhone(number, ownPhone) ? REMOVED : number))

  // First name and family name next to each other leave one mark, not two.
  return maskNames(masked, [person.fullName, ...nameParts, ...(person.alsoRemove ?? [])]).replace(
    /\[removed\](?:[ ,]{1,2}\[removed\])+/g,
    REMOVED
  )
}

/** The text without the marks, for the search: "removed" is not in it. */
export function withoutMarks(text: string) {
  return text.replaceAll(REMOVED, ' ')
}
