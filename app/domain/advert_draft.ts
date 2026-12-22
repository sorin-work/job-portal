import { LINK_TARGET, findGaps, namesGap } from './advert_gaps.js'
import {
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  SENIORITIES,
  type EmploymentType,
  type RemotePolicy,
  type Seniority,
} from './job_options.js'
import { readMoney, statedSalaries, type StatedSalary } from './stated_salary.js'

/**
 * What a model wrote from an employer's notes, made to fit the advert form.
 * Values that do not fit are repaired or dropped one by one, and facts the
 * notes do not have become gaps ("[salary range]").
 */

export const NOTES_LENGTH = { min: 10, max: 5000 } as const

/** The same as in app/validators/job.ts, except for the questions: it allows ten. */
export const DRAFT_LIMITS = {
  title: { min: 3, max: 140 },
  description: { min: 30, max: 20_000 },
  location: 120,
  tag: 40,
  tags: 8,
  question: { min: 3, max: 300 },
  questions: 5,
} as const

export type DraftQuestion = { prompt: string; kind: 'text' | 'yes_no'; required: boolean }

export type AdvertDraft = {
  title: string | null
  description: string
  tags: string[]
  seniority: Seniority | null
  location: string | null
  remotePolicy: RemotePolicy | null
  employmentType: EmploymentType | null
  salary: StatedSalary | null
  questions: DraftQuestion[]
  /** Fields left alone because the notes do not say. */
  notStated: Array<'salary' | 'location'>
}

/**
 * Null when there is no description to speak of, and with it no draft.
 */
export function tidyDraft(answer: Record<string, unknown>, notes: string): AdvertDraft | null {
  const title = tidyTitle(answer.title, notes)
  const description = tidyDescription(answer.description, notes, title)
  if (description.length < DRAFT_LIMITS.description.min) return null

  const salary = chooseSalary(statedSalaries(notes), answer.salary)
  const location = tidyLocation(answer.location, notes)
  const remotePolicy = stated(answer.remotePolicy, REMOTE_POLICIES, REMOTE_WORDS, notes)
  return {
    title,
    description,
    tags: tidyTags(answer.tags, notes),
    seniority: oneOf(answer.seniority, SENIORITIES),
    location,
    remotePolicy,
    employmentType: stated(answer.employmentType, EMPLOYMENT_TYPES, EMPLOYMENT_WORDS, notes),
    salary,
    questions: tidyQuestions(answer.questions, notes),
    notStated: [
      ...(salary ? [] : (['salary'] as const)),
      ...(location || remotePolicy === 'remote' ? [] : (['location'] as const)),
    ],
  }
}

function tidyTitle(value: unknown, notes: string): string | null {
  const title = cut(tidyLine(value, notes), DRAFT_LIMITS.title.max)
  return title.length >= DRAFT_LIMITS.title.min ? title : null
}

function tidyDescription(value: unknown, notes: string, title: string | null) {
  let text = tidyText(value, notes)
  const heading = /^#{1,6}\s+(.*)\n?/.exec(text)
  // The page already shows the title above the description.
  if (heading && title && letters(heading[1]) === letters(title)) {
    text = text.slice(heading[0].length)
  }
  text = text.replace(/^#(?=\s)/gm, '##').trim()
  if (text.length <= DRAFT_LIMITS.description.max) return text
  const start = text.slice(0, DRAFT_LIMITS.description.max)
  return start.slice(0, Math.max(start.lastIndexOf('\n'), 1)).trim()
}

function tidyTags(value: unknown, notes: string): string[] {
  const list = Array.isArray(value) ? value : [value]
  const tags = new Map<string, string>()
  // The form separates tags with commas, so none may hold one.
  for (const item of list.flatMap((tag) => (typeof tag === 'string' ? tag.split(/[,\n]/) : []))) {
    const tag = tidyLine(item, notes).replace(/^#/, '').trim()
    if (!tag || tag.length > DRAFT_LIMITS.tag || findGaps(tag).length > 0) continue
    if (!tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag)
  }
  return [...tags.values()].slice(0, DRAFT_LIMITS.tags)
}

function tidyQuestions(value: unknown, notes: string): DraftQuestion[] {
  const questions = new Map<string, DraftQuestion>()
  for (const item of Array.isArray(value) ? value : []) {
    const given: Record<string, unknown> =
      typeof item === 'string' ? { prompt: item } : isRecord(item) ? item : {}
    const prompt = tidyLine(given.prompt ?? given.question, notes)
    const { min, max } = DRAFT_LIMITS.question
    if (prompt.length < min || prompt.length > max || questions.has(letters(prompt))) continue
    questions.set(letters(prompt), {
      prompt,
      kind: /^(?:yes.?(?:or.?)?no|bool)/i.test(String(given.kind)) ? 'yes_no' : 'text',
      required: given.required !== false,
    })
  }
  return [...questions.values()].slice(0, DRAFT_LIMITS.questions)
}

/** The parts of "Rotterdam, Netherlands" that the notes mention. */
function tidyLocation(value: unknown, notes: string): string | null {
  if (typeof value !== 'string') return null
  const known = ` ${letters(notes)} `
  const parts = value
    .split(',')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => letters(part) && known.includes(` ${letters(part)} `))
    .filter((part) => !/^(?:remote|hybrid|on.?site|anywhere)$/i.test(part))
  const location = parts.join(', ')
  return location && location.length <= DRAFT_LIMITS.location ? location : null
}

/**
 * The salary is read from the notes, not from the answer. The answer only
 * says which one is meant when the notes state several.
 */
function chooseSalary(found: StatedSalary[], answer: unknown): StatedSalary | null {
  if (found.length <= 1) return found[0] ?? null
  if (!isRecord(answer)) return null
  const chosen = [answer.min, answer.max].map(Number).filter((amount) => amount > 0)
  const matching = found.filter(
    (salary) =>
      chosen.length > 0 && chosen.every((amount) => amount === salary.min || amount === salary.max)
  )
  return matching.length === 1 ? matching[0] : null
}

const REMOTE_WORDS: Record<RemotePolicy, RegExp> = {
  onsite: /on.?site|in.?office|(?:in|at|from) (?:the|our) (?:office|shop|clinic|depot|store)/i,
  hybrid: /hybrid|remote|home|office/i,
  remote: /remote|home.?office|work(?:ing)? from home|wfh|anywhere/i,
}

const EMPLOYMENT_WORDS: Record<EmploymentType, RegExp> = {
  full_time: /full.?time|vollzeit/i,
  part_time: /part.?time|teilzeit|(?:days|hours|h) (?:a|per) week/i,
  contract: /contract|freelance/i,
  temporary: /tempor|fixed.?term|cover|seasonal/i,
  internship: /\bintern(?:s|ship)?\b|praktik/i,
}

function oneOf<Option extends string>(value: unknown, options: Record<Option, string>) {
  if (typeof value !== 'string') return null
  const key = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  const labels = Object.entries(options) as Array<[Option, string]>
  const found = labels.find(
    ([option, label]) => key === option || key === label.toLowerCase().replace(/\s+/g, '_')
  )
  return found?.[0] ?? null
}

/** An option the model chose, if the notes have a word for it. */
function stated<Option extends string>(
  value: unknown,
  options: Record<Option, string>,
  words: Record<Option, RegExp>,
  notes: string
): Option | null {
  const option = oneOf(value, options)
  return option && words[option].test(notes) ? option : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function letters(text: string) {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function cut(text: string, max: number) {
  if (text.length <= max) return text
  const start = text.slice(0, max)
  return start.slice(0, start.lastIndexOf(' ') > 0 ? start.lastIndexOf(' ') : max).trim()
}

function tidyLine(value: unknown, notes: string) {
  return tidyText(value, notes)
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/\*\*|__/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function tidyText(value: unknown, notes: string): string {
  if (typeof value !== 'string') return ''
  const text = withoutHtml(value.slice(0, 2 * DRAFT_LIMITS.description.max).replace(/\r\n?/g, '\n'))
    // Code has no place in an advert, and a gap inside it would not count.
    .replace(/^ {0,3}(?:```|~~~).*$/gm, '')
    .replace(/`/g, '')
    .replace(/\\([[\]])/g, '$1')
  const linked = withoutInventedLinks(text, notes)
  return withoutInventedFigures(markGaps(linked, notes), notes)
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function withoutHtml(text: string) {
  const asBracket = (whole: string, inside: string) => (namesGap(inside) ? `[${inside}]` : whole)
  return text
    .replace(/<([^<>/\n]+)>/g, asBracket)
    .replace(/\{\{?\s*([^{}\n]+?)\s*\}?\}/g, asBracket)
    .replace(/<(https?:\/\/[^<>\s]+)>/gi, '$1')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
}

function withoutInventedLinks(text: string, notes: string) {
  const known = notes.toLowerCase()
  const isKnown = (address: string) => {
    const bare = address
      .replace(/^<|>$/g, '')
      .replace(/^(?:https?:\/\/|mailto:)/i, '')
      .replace(/[/.,;:!?)]+$/, '')
      .toLowerCase()
    return bare.length > 3 && known.includes(bare)
  }

  let out = ''
  let rest = text
  for (let match; (match = /(!?)\[([^[\]\n]*)\](?=\()/.exec(rest));) {
    const after = rest.slice(match.index + match[0].length)
    const target = LINK_TARGET.exec(after)
    out += rest.slice(0, match.index)
    if (!target) out += match[0]
    else if (match[1]) out += ''
    else if (isKnown(target[1])) out += match[0] + target[0]
    else out += namesGap(match[2]) ? `[${match[2]}]` : match[2]
    rest = after.slice(target?.[0].length ?? 0)
  }
  return (out + rest)
    .replace(/https?:\/\/[^\s<>()[\]]+/gi, (url) => (isKnown(url) ? url : '[fill in: link]'))
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (email) =>
      isKnown(email) ? email : '[fill in: email address]'
    )
}

const LABELS =
  /^(?:\p{L}{1,3}(?:\s?[/|,]\s?[\p{L}*]{1,7})+|remote|hybrid|on.?site|full.?time|part.?time)$/iu

/**
 * Writes every placeholder so that findGaps() sees it wherever it stands.
 */
function markGaps(text: string, notes: string) {
  return text.replace(/\[([^[\]\n]*)\]/g, (whole, inside: string, index: number) => {
    const after = text.slice(index + whole.length)
    const name = inside.replace(/[*_]/g, '').replace(/\s+/g, ' ').trim()
    const isPlain =
      !/\p{L}/u.test(name) ||
      /^x$/i.test(name) ||
      name.startsWith('^') ||
      LABELS.test(name) ||
      LINK_TARGET.test(after) ||
      (notes.includes(whole) && !namesGap(name))
    if (isPlain) return whole
    const gap = namesGap(name) ? name.toLowerCase() : `fill in: ${name.slice(0, 100)}`
    const before = /[!\]\p{L}\p{N}]$/u.test(text.slice(0, index)) ? ' ' : ''
    return `${before}[${gap}]${/^[[(]/.test(after) ? ' ' : ''}`
  })
}

const NUMBER_WORDS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' '
  )

const COUNTED =
  /(?<![\p{L}\d.,/:-])(\d+(?:[.,]\d+)*(?:\s?(?:-|–|to)\s?\d+)?)(?=\+?[\s-]{0,3}(?:(?!(?:and|or|for|in|with|of|to|on|at)\s)[\p{L}-]+\s+){0,2}?(?:days?|weeks?|months?|years?|hours?|person|people|employees|colleagues|engineers|developers|customers|clients|users|countries|offices|locations|percent|%)(?!\p{L}))/giu
const TEAM_OF = /(?<=(?:team|group|company|staff) of (?:about |around |over )?)\d+(?![\d%])/giu
const SINCE = /(?<=(?:since|founded in|established in|started in) )(?:19|20)\d\d(?!\d)/gi
const ABOUT_PAY =
  /(?<!\p{L})(?:salary|pay|wages?|compensation|remuneration|gross|per (?:year|annum|month|hour))(?!\p{L})/iu

/**
 * Amounts of money and counts that are not in the notes: the figures a
 * model likes to make up ("30 days of holiday", "a team of 12").
 */
function withoutInventedFigures(text: string, notes: string) {
  const inNotes = readMoney(notes)
  const numbers = new Set(inNotes.flatMap((money) => money.values))
  for (const digits of notes.match(/\d+/g) ?? []) numbers.add(Number(digits))
  for (const word of notes.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (NUMBER_WORDS.includes(word)) numbers.add(NUMBER_WORDS.indexOf(word))
  }
  const currencies = new Set(inNotes.map((money) => money.currency))
  const hasSalary = statedSalaries(notes).length > 0
  const unknown = (figures: string) =>
    (figures.match(/\d+/g) ?? []).some((digits) => !numbers.has(Number(digits)))

  const checkMoney = (part: string, line: string) => {
    let out = ''
    let from = 0
    for (const money of readMoney(part)) {
      const bare =
        ABOUT_PAY.test(line) &&
        Math.max(...money.values) >= 1000 &&
        !/^(?:(?:19|20)\d\d|401\s?k)$/i.test(money.text)
      if (!money.hasCurrency && !bare) continue
      const known =
        money.values.every((value) => numbers.has(value)) &&
        (!money.hasCurrency || currencies.has(money.currency))
      if (known) continue
      const gap = ABOUT_PAY.test(line) && !hasSalary ? '[salary range]' : '[amount]'
      out += part.slice(from, money.index) + gap
      from = money.index + money.text.length
    }
    return out + part.slice(from)
  }
  const checkCounts = (part: string) =>
    part
      .replace(COUNTED, (figures) =>
        figures !== '100' && unknown(figures.replace(/(?<=\d)[.,](?=\d{3})/g, ''))
          ? '[number]'
          : figures
      )
      .replace(TEAM_OF, (figures) => (unknown(figures) ? '[number]' : figures))
      .replace(SINCE, (figures) => (unknown(figures) ? '[year]' : figures))

  // Outside of brackets only: what is in one is a gap or the text of a link.
  const outside = (line: string, change: (part: string) => string) =>
    line
      .split(/(\[[^[\]]*\](?:\([^()\s]*\))?)/)
      .map((part, index) => (index % 2 ? part : change(part)))
      .join('')
  return text
    .split('\n')
    .map((line) =>
      outside(
        outside(line, (part) => checkMoney(part, line)),
        checkCounts
      )
    )
    .join('\n')
}
