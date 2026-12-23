import { INVISIBLE } from './llm.js'
import { fold } from './words.js'

/**
 * What a company can tell somebody it rejects: a reason from this list, a
 * text of its own, both or nothing.
 *
 * Every reason is about the job and can be read out to the person as it
 * stands. Please keep it that way when adding one: nothing about age, family,
 * health, origin or permits, no "overqualified", and no "fit with the team",
 * which says nothing and hides all of those. A key that is in use stays.
 */
export const REJECTION_REASONS = {
  filled: 'The position has been filled.',
  closer: 'Other applications were closer to what the advert asks for.',
  skill: 'The job needs a skill that the application does not show enough of.',
  experience: 'The job needs more experience with this kind of work.',
  conditions: 'The start date, the hours or the place of work of the job do not match.',
  pay: 'The pay that was asked for is more than is planned for the job.',
  paused: 'The position is not being filled for now.',
} as const

export type RejectionReason = keyof typeof REJECTION_REASONS

export const REJECTION_LIMITS = {
  message: 1000,
  /** Notes for one draft. */
  notes: 10,
} as const

/** What goes along with a rejection. Both null is a rejection without a word. */
export type Explanation = {
  reason: RejectionReason | null
  message: string | null
  /** The text is the draft of a model to the letter. */
  isDraft?: boolean
}

/** The sentence for a stored key, or null for none and for one nobody knows any more. */
export function reasonText(reason: string | null): string | null {
  return reason && Object.hasOwn(REJECTION_REASONS, reason)
    ? REJECTION_REASONS[reason as RejectionReason]
    : null
}

/** A text as it is stored: no characters nobody can see, no gaping holes. */
export function cleanMessage(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE, '')
    .replace(/[^\S\n]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * What a draft has where names were taken out of the notes. Somebody would
 * otherwise read "Dear [name]", and in an email from a company at that.
 */
export function leftOverLabel(text: string): string | null {
  return /\[(?:name|email|phone)\]/i.exec(text)?.[0] ?? null
}

/* ----------------------------------------------------- what a model wrote */

const GREETING =
  /^(?:dear|hello|hi|hey|good (?:morning|day)|hallo|liebe[rs]?|guten tag)\b[^\n.!?]{0,60}[,!]?\n+/i
const GOODBYE =
  /\n+(?:(?:kind|best|warm|many)\b[^\n]{0,20}\b(?:regards|wishes)|regards|sincerely|yours|best|mit freundlichen gr)[^\n]{0,30}(?:\n[^\n]{0,80}){0,3}$/i

/**
 * The answer of a model as plain text for the field: the email greets by
 * itself and has no formatting. Empty when there was nothing to say.
 */
export function tidyRejectionDraft(answer: string): string {
  const text = cleanMessage(answer)
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/^[ \t]{0,3}(?:#{1,6}|[-*•])[ \t]+/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(GREETING, '')
    .replace(GOODBYE, '')
  const clean = cleanMessage(text)
  if (clean.length <= REJECTION_LIMITS.message) return clean
  // A whole sentence less is better than half a one more.
  const start = clean.slice(0, REJECTION_LIMITS.message)
  const end = Math.max(...['. ', '! ', '? ', '.\n', '。'].map((stop) => start.lastIndexOf(stop)))
  return end > 0 ? start.slice(0, end + 1).trim() : start.trim()
}

/**
 * What somebody should look at before a draft goes out. These are found by
 * comparing words. They find what is easy to find and prove nothing: reading
 * the text is still up to a person.
 */
export const DRAFT_REMARKS = {
  copied: 'Word for word from a note',
  personal: 'Maybe about the person and not the job',
  promise: 'Sounds like a promise',
  unknown: 'Neither in the notes you ticked nor in the advert',
} as const

/** `quote` is a part of the text as it is written there. */
export type DraftRemark = { kind: keyof typeof DRAFT_REMARKS; quote: string }

/** What the model was given to write from. */
export type DraftSources = {
  notes: string[]
  /** Title and text of the advert, which everybody may read. */
  advert: string
  /** Other words that need no source, such as the company's name. */
  known?: string
}

const DENSE = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}'
const TOKEN = new RegExp(
  `[${DENSE}]|(?:(?![${DENSE}])(?:[\\p{L}\\p{N}\\p{M}+#]|['’](?=\\p{L})))+`,
  'gu'
)
const IS_DENSE = new RegExp(`[${DENSE}]`, 'u')

type Token = { word: string; start: number; end: number }

function tokens(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map((match) => ({
    word: fold(match[0]).replace(/['’]/g, ''),
    start: match.index,
    end: match.index + match[0].length,
  }))
}

/** Five words in a row are seldom chance; of signs without spaces it takes ten. */
const longEnough = (run: Token[]) => run.length >= (run.some(isDense) ? 10 : 5)
const isDense = ({ word }: Token) => IS_DENSE.test(word)

const joined = (list: Token[]) => ` ${list.map(({ word }) => word).join(' ')} `

/**
 * The longest passages of the text that are in one of the notes with the same
 * words in the same order, whatever the punctuation. What the advert says as
 * well is public anyway.
 */
export function copiedPassages(text: string, notes: string[], advert = ''): string[] {
  const written = tokens(text)
  const sources = notes.map((note) => joined(tokens(note)))
  const open = joined(tokens(advert))
  const found: string[] = []
  for (let from = 0; from < written.length;) {
    let to = from
    while (
      to < written.length &&
      sources.some((source) => source.includes(joined(written.slice(from, to + 1))))
    ) {
      to++
    }
    const run = written.slice(from, to)
    if (longEnough(run) && !open.includes(joined(run))) {
      found.push(text.slice(run[0].start, run.at(-1)!.end))
      from = to
    } else from++
  }
  return found
}

const PROMISE =
  /\b(?:we(?:'|’)?ll|we (?:will|shall|would (?:love|like|be happy)|hope to|look forward)|(?:keep|hold|store) (?:your|you)|(?:in|for) (?:the )?future|future (?:roles?|jobs?|openings?|positions?|opportunit\w+)|next time|(?:apply|try) again|get back to you|stay in touch|(?:contact|invite|consider) you|guarantee\w*|promis\w+)\b/i

const PERSONAL =
  /\b(?:age|aged|(?:too|so) (?:old|young)|young\w*|older|gender|male|female|wom[ae]n|married|pregnan\w*|parent\w*|mother|father|child(?:ren)?|childcare|kids|famil(?:y|ies)|religio\w*|nationalit\w*|origin|accent|native|ethnic\w*|racial|disab\w*|health(?![ -]?care)|illness|sick\w*|visa|permit|cultur\w*|personalit\w*|character|attitude|chemistry|appearance|voice|nervous\w*|(?:fit|fits|fitting) (?:in|into|with)\b|overqualified)\b/i

const COUNTS =
  'two three four five six seven eight nine ten eleven twelve fifteen twenty thirty'.split(' ')
const COUNT_VALUES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 30]

const numberOf = (word: string) =>
  COUNTS.includes(word) ? String(COUNT_VALUES[COUNTS.indexOf(word)]) : word

const sentences = (text: string) => text.split(/(?<=[.!?。])\s+|\n+/).filter(Boolean)

/**
 * Numbers and names that none of the sources has: the facts a model invents
 * most often. In languages that write every noun with a capital, such as
 * German, capitals say nothing, so there only numbers are looked at.
 */
function withoutSource(text: string, sources: DraftSources): string[] {
  const given = new Set(
    tokens([...sources.notes, sources.advert, sources.known ?? ''].join('\n')).map(({ word }) =>
      numberOf(word)
    )
  )
  const starts = new Set<number>()
  let at = 0
  for (const sentence of sentences(text)) {
    at = text.indexOf(sentence, at)
    starts.add(tokens(text.slice(at, at + sentence.length))[0]?.start + at)
    at += sentence.length
  }
  const all = tokens(text)
  const inside = all.filter(({ start }) => !starts.has(start))
  const capital = ({ start }: Token) => /\p{Lu}/u.test(text[start])
  const capitalsMean = inside.filter(capital).length <= Math.max(3, inside.length * 0.15)
  return all
    .filter((token) => {
      const isNumber = /\d/.test(token.word) || COUNTS.includes(token.word)
      const isName =
        capitalsMean && token.word !== 'i' && !starts.has(token.start) && capital(token)
      return (isNumber || isName) && !given.has(numberOf(token.word))
    })
    .map(({ start, end }) => text.slice(start, end))
}

export function remarksOnDraft(text: string, sources: DraftSources): DraftRemark[] {
  const remarks: DraftRemark[] = [
    ...copiedPassages(text, sources.notes, sources.advert).map(
      (quote) => ({ kind: 'copied', quote }) as const
    ),
  ]
  for (const sentence of sentences(text)) {
    if (PERSONAL.test(sentence)) remarks.push({ kind: 'personal', quote: sentence })
    if (PROMISE.test(sentence)) remarks.push({ kind: 'promise', quote: sentence })
  }
  for (const quote of new Set(withoutSource(text, sources))) {
    remarks.push({ kind: 'unknown', quote })
  }
  return remarks
}

/** Whether a remark still concerns the text after somebody has worked on it. */
export function stillThere(text: string, { quote }: DraftRemark): boolean {
  const escaped = quote.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')
  return (
    new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(text) ||
    // Signs without spaces have letters on both sides.
    (IS_DENSE.test(quote) && text.includes(quote))
  )
}
