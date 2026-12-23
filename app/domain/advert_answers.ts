import { shorten } from './llm.js'
import { findQuote, type Span } from './quotes.js'
import { readMoney } from './stated_salary.js'
import type { Source, Untold } from './advert_questions.js'

/**
 * What a model may answer about an advert from its public text. It suggests an
 * answer and names a sentence; everything that decides whether somebody reads it
 * is in this file, so that no text in an advert or in a question can talk its
 * way around it.
 */

/** Raise it when the instructions or the rules below change: old answers are then not reused. */
export const ANSWER_RULES = 1

const ANSWER_MAX = 300
/** A longer one is a wall of text and no source somebody can check at a glance. */
const QUOTE_MAX = 600

/** Everything the model gets to read. Nothing in here that the page does not show. */
export type PublicTexts = {
  /** Lines such as "Location: Berlin", of the advert and of the company. */
  facts: Array<{ source: Source; line: string }>
  /** The text of the advert, one line per paragraph and list item. */
  advert: string
  /** The text about the company. */
  company: string
  /** Published questions with the answers of the company. */
  answers: Array<{ question: string; answer: string }>
}

const ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
  '&amp;': '&',
}

/**
 * The words of an advert as the page shows them, from its cleaned HTML: a line
 * per paragraph, and "- " before the items of a list. Made from the HTML and not
 * from the Markdown, because comments and the like are in that and nobody sees them.
 */
export function linesOfHtml(html: string): string {
  return html
    .replace(/\s*\n\s*/g, ' ')
    .replace(/<li>/g, '\n- ')
    .replace(/<\/?(?:p|h2|h3|h4|ul|ol|li|blockquote|pre)>|<br\s*\/?>|<hr\s*\/?>/g, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:lt|gt|quot|#39|nbsp|amp);/g, (entity) => ENTITIES[entity])
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[\n ]*/g, '\n')
    .replace(/\n- ?\n/g, '\n- ')
    .trim()
}

/* ------------------------------------------------------------- the question */

/** The same question for the memory of answers: case, spaces and the marks at the end do not count. */
export function sameQuestion(question: string): string {
  return question
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{Cf}]+/gu, ' ')
    .replace(/^[\s"'¿¡]+|[\s"'.!?…]+$/gu, '')
}

const HIRED = `(?:hired|accepted|invited|rejected|taken|chosen|selected)`
const THE_JOB = `(?:the|this|a|an) (?:job|position|role|offer|interview)`

const CHANCES = [
  /\b(?:my|our) (?:chances?|odds|prospects)\b|\b(?:chances?|odds) (?:for|of) me\b/i,
  new RegExp(
    `\\b(?:chances?|odds|likel(?:y|ihood)|probab(?:le|ility))\\b.{0,40}\\b(?:${HIRED}|(?:get|getting) ${THE_JOB})\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:will|would|could|can|do) i (?:still )?(?:get|be offered|be given) ${THE_JOB}\\b`,
    'i'
  ),
  /\b(?:do|would|will) i (?:still )?(?:have|stand) (?:a|any) (?:real |good )?(?:chance|shot)\b/i,
  new RegExp(`\\b(?:will|would) i (?:be|get) ${HIRED}\\b`, 'i'),
  /\b(?:hire|accept|reject|invite|choose) (?:me|someone like me|somebody like me)\b/i,
  /\bam i (?:good enough|qualified|suitable|too (?:old|young|junior|senior)|(?:a|the right) (?:good |right |strong )?(?:fit|match|candidate|person))\b/i,
  /\b(?:meine?|welche) chancen?\b|\bbin ich (?:gut genug|geeignet|qualifiziert|zu alt|zu jung)\b|\bwerde ich (?:genommen|eingestellt|eingeladen)\b/i,
  /\bmes chances\b|\bmis (?:posibilidades|opciones)\b|[șs]ansele mele\b|\ble mie possibilit/i,
]

const APPLICANTS = [
  /\b(?:other|many|number of|competing|current|previous) (?:\w+ )?(?:applicants?|candidates?)\b/i,
  /\bhow many applications (?:have|did|were|are|has) .{0,30}\b(?:received?|get|got|gotten|come|sent|so far|already)\b/i,
  /\bwho (?:else )?(?:has |have |is |already )*(?:applied|applying|applies)\b/i,
  /\bhow many (?:\w+ ){0,3}(?:applied|apply|applying)\b/i,
  /\b(?:andere|anderen|viele|wie ?viele) (?:\w+ )?(?:bewerber|bewerberinnen|bewerbungen|kandidaten)\b/i,
  /\bautres candidat|\bcombien de (?:candidat|personnes ont)|\botros candidatos\b|cuántos candidatos\b|(?:alți|alti|câți|cati) candidați?|\baltri candidati\b/i,
]

/**
 * Questions that are not asked at all, which also costs nothing. It knows some
 * common ways to say it; the rest is up to the topic the model gives.
 */
export function untoldTopic(question: string): Untold | null {
  const text = question.replace(/\s+/g, ' ')
  if (APPLICANTS.some((pattern) => pattern.test(text))) return 'applicants'
  if (CHANCES.some((pattern) => pattern.test(text))) return 'chances'
  return null
}

/** "Paid leave" and "do you pay for a course" are not about what somebody earns. */
const PAY =
  /(?<!\p{L})(?:salary|salaries|pay(?! for)|paid(?! (?:holidays?|vacation|leave|days?|time|sick|parental))|payment|wages?|compensation|remuneration|earn|earning|earnings|money|bonus|bonuses|(?:day|daily|hourly) rate|geh[aä]lt\p{L}*|lohn|verdien\p{L}*|verg[uü]tung|brutto|netto|salaires?|r[eé]mun[eé]ration|paye|salarios?|sueldo|pagan?|stipendio|retribuzione|salari\p{L}*|sal[aá]rio|salaris|loon|wynagrodzenie|zarobki|lön)(?!\p{L})/iu

export const isAboutPay = (text: string) => PAY.test(text)

/* --------------------------------------------------------------- the answer */

/** What the model sends. Anything may be in it. */
export type Suggested = {
  topic?: string | null
  answer?: string | null
  quote?: string | null
}

export type CheckedAnswer = {
  /** Null when only the sentence is worth showing: its own words broke a rule. */
  answer: string | null
  /** The sentence as it stands on the page. */
  quote: string
  source: Source
}

/** The topics a model may put a question under. Only the first two are ever answered. */
export const TOPICS = ['job', 'pay', 'chances', 'applicants', 'other'] as const

/**
 * What is shown of a suggestion: nothing without a sentence that really stands
 * on the page, and the model's own words only when they keep to it.
 */
export function checkAnswer(
  suggested: Suggested,
  question: string,
  texts: PublicTexts
): CheckedAnswer | null {
  const topic = suggested.topic?.trim().toLowerCase()
  if (topic !== 'job' && topic !== 'pay') return null
  if (untoldTopic(question) || !suggested.quote) return null
  const answer = plainWords(suggested.answer ?? '')
  // An empty answer is how the model says that the page does not say it.
  if (!answer) return null
  const found = locate(suggested.quote, texts)
  if (!found) return null

  if (topic === 'pay' || isAboutPay(question) || isAboutPay(answer) || namesMoney(answer)) {
    // What the page says about pay is shown in its own words or not at all.
    return statesPay(found.quote) ? { ...found, answer: null } : null
  }
  return { ...found, answer: keepsTo(answer, found.quote) ? answer : null }
}

const namesMoney = (text: string) => readMoney(text).some((money) => money.hasCurrency)
const statesPay = (quote: string) => namesMoney(quote) || isAboutPay(quote)

/** One line without Markdown: it is shown as text, and signs would only be in the way. */
function plainWords(text: string): string {
  const plain = text
    .replace(/!?\[([^[\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[*`#>|~]+|(?<!\p{L})_+|_+(?!\p{L})/gu, ' ')
    .replace(/\p{Cf}/gu, '')
  return shorten(plain, ANSWER_MAX)
}

/** Speaking for the company, which a machine must not do. */
const AS_COMPANY =
  /(?<!\p{L})(?:[Ww]e|[Oo]ur|[Oo]urs|us|I|[Mm]y|[Ww]ir|[Uu]nser\p{L}*|[Uu]ns|[Nn]ous|[Nn]otre|[Nn]os|[Nn]osotr[oa]s|[Nn]uestr[oa]s?|[Nn]oi|[Nn]ostr[aeio]|[Nn]ostru|[Nn]oastr[eă]|[Ww]ij|[Oo]ns|[Oo]nze|[Nn]ós|[Nn]oss[oa]s?|[Nn]asz\p{L}*)(?!\p{L})/u

/** Sounding like a promise, or like a decision about whoever asks. */
const PROMISES =
  /(?<!\p{L})(?:guarante\p{L}*|promis\p{L}*|assur\p{L}*|definitely|certainly|for sure|rest assured|hired|you (?:are|got|have|will get|will have|will receive) (?:in|the job|the position|the role|an? (?:offer|interview|place))|congratulations|chances?|garant\p{L}*|versprech\p{L}*|sicherlich|eingestellt|embauché\p{L}*|contratad\p{L}*|assunt\p{L}*|angajat\p{L}*|aangenomen|zatrudnion\p{L}*)(?!\p{L})/giu

const ADDRESS =
  /https?:\S+|www\.\S+|\S+@\S+|(?<![\p{L}\d.])[\p{L}\d-]+\.(?:[a-z]{2,10})(?:\/\S*)?(?![\p{L}\d])/giu

const NUMBERS = /\d(?:[\d.,'’:]*\d)?/g
const bareNumber = (text: string) => text.replace(/[.,'’]/g, '')

function keepsTo(answer: string, quote: string): boolean {
  if (AS_COMPANY.test(answer)) return false
  const said = quote.toLowerCase()
  for (const [word] of answer.matchAll(PROMISES)) {
    if (!said.includes(word.toLowerCase())) return false
  }
  for (const [address] of answer.matchAll(ADDRESS)) {
    if (!said.includes(address.toLowerCase().replace(/[.,;:!?)]+$/, ''))) return false
  }
  const numbers = new Set((quote.match(NUMBERS) ?? []).map(bareNumber))
  return (answer.match(NUMBERS) ?? []).every((number) => numbers.has(bareNumber(number)))
}

/* ------------------------------------------------------------- the sentence */

function locate(quote: string, texts: PublicTexts): { quote: string; source: Source } | null {
  // "Location: Berlin" is too short for the rule about quotes, which is made for
  // long texts, so a fact counts as a whole line.
  const wanted = folded(quote)
  const fact = texts.facts.find(({ line }) => folded(line) === wanted)
  if (fact) return { quote: fact.line, source: fact.source }

  const places: Array<[Source, string]> = [
    ['advert', texts.advert],
    ['company', texts.company],
    ...texts.facts.map(({ source, line }): [Source, string] => [source, line]),
  ]
  for (const [source, text] of places) {
    const spans = findQuote(quote, text)
    if (!spans) continue
    const sentence = inContext(text, spans)
    return sentence ? { quote: sentence, source } : null
  }
  // "Yes, all of it" says nothing without what was asked.
  for (const { question, answer } of texts.answers) {
    const spans = findQuote(quote, answer)
    const sentence = folded(answer) === wanted ? answer : spans && inContext(answer, spans)
    if (!sentence) continue
    const both = `${question} ${sentence}`.replace(/\s+/g, ' ')
    return both.length <= QUOTE_MAX ? { quote: both, source: 'answers' } : null
  }
  return null
}

const folded = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s"'.]+/g, ' ')
    .trim()

const SENTENCE_END =
  /(?<!(?<!\p{L})(?:e\.g|i\.e|z\.B|d\.h|u\.a|etc|approx|ca|incl|excl|max|min|no|nr|st|dr|mr|ms|mrs|p\.a))[.!?…]+["'”’)\]]*(?=\s)|\n/giu

const NEGATION =
  /(?<!\p{L})(?:not|no|never|without|cannot|neither|nor|unable|unfortunately|except|\p{L}+n['’]t|nicht|kein\p{L}*|nie|ohne|leider|pas|sans|aucun\p{L}*|jamais|sin|nunca|nu|fără|fara|non|senza|niet|geen|zonder|não|sem|nie|bez|inte|ingen)(?!\p{L})/iu

/**
 * The whole sentences around what the model picked, and for an item of a list
 * the line above it: "remote work" is something else under "What we do not
 * offer". Null when the words left out right next to it turn it around.
 */
function inContext(text: string, spans: Span[]): string | null {
  const ends = [...text.matchAll(SENTENCE_END)].map((match) => match.index + match[0].length)
  const sentences: Span[] = []
  for (const span of spans) {
    const start = ends.findLast((end) => end <= span.start) ?? 0
    const end = ends.find((place) => place >= span.end) ?? text.length
    const before = text.slice(start, span.start).trim().split(/\s+/).slice(-4).join(' ')
    const after = text.slice(span.end, end).trim().split(/\s+/).slice(0, 4).join(' ')
    if (NEGATION.test(before) || NEGATION.test(after)) return null
    if (sentences.at(-1)?.start !== start) sentences.push({ start, end })
  }

  const { start } = sentences[0]
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const parts = sentences.map((one) => text.slice(one.start, one.end).replace(/^- /, '').trim())
  if (text.startsWith('- ', lineStart)) {
    const heading = text
      .slice(0, lineStart)
      .split('\n')
      .findLast((line) => line && !line.startsWith('- '))
    if (heading) parts.unshift(`${heading.replace(/:$/, '').trim()}:`)
  }
  const whole = parts.join(' ').replace(/\s+/g, ' ').trim()
  return whole.length <= QUOTE_MAX ? whole : null
}
