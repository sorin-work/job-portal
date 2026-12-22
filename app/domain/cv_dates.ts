/**
 * Dates as people write them in a CV: "since March 2021", "03/2021 -
 * present", "10.2013 – 02.2019", "Sept '17", "2015 – 2017".
 */

import { PROFILE_LIMITS, monthOf } from '#domain/profile'
import { fold } from '#domain/words'

const MONTH_LANGUAGES =
  'en de fr es it pt nl ro pl sv da nb fi cs sk hu tr ru uk bg el et lv lt'.split(' ')

/**
 * The names of the months, long and short and as they stand next to a day,
 * which several languages write differently. No name in these languages
 * means two different months.
 */
const MONTHS = new Map<string, number>([['sept', 9]])
for (const language of MONTH_LANGUAGES) {
  for (const month of ['long', 'short'] as const) {
    for (const day of [undefined, 'numeric'] as const) {
      const format = new Intl.DateTimeFormat(language, { month, day, timeZone: 'UTC' })
      for (let index = 0; index < 12; index++) {
        const part = format
          .formatToParts(Date.UTC(2021, index, 1))
          .find(({ type }) => type === 'month')
        const name = fold(part?.value ?? '').replace(/\./g, '')
        if (/^\p{L}{3,}$/u.test(name) && !MONTHS.has(name)) MONTHS.set(name, index + 1)
      }
    }
  }
}

const NOW_WORDS = [
  'present|now|nowadays|current|currently|today|ongoing|to date|till date',
  'heute|jetzt|aktuell|laufend|gegenwartig|andauernd',
  "aujourd'hui|aujourd’hui|en cours|actuel|actuellement|maintenant|ce jour",
  'actual|actualmente|actualidad|presente|hoy|en curso|attuale|attualmente|oggi|in corso|atual|atualmente|hoje',
  'heden|nu|huidig|prezent|in prezent|obecnie|nadal|do dzis|teraz|nuvarande|pagaende|nutid|nykyinen|soucasnost|dosud|jelenleg|gunumuz|halen|devam ediyor',
  'настоящее время|н\\.\\s?в|сеичас|сегодня|теперішніи час|дотепер|зараз|сьогодні|σημερα',
].join('|')
const SINCE_WORDS = 'since|seit|depuis|desde|dal|sinds|sedan|siden|din|od|с|з|від|ab'

const NOW = new RegExp(String.raw`(?<!\p{L})(?:${NOW_WORDS})(?!\p{L})|至今|现在|現在|현재`, 'gu')
const SINCE = new RegExp(String.raw`^\s*(?:${SINCE_WORDS})(?!\p{L})`, 'u')

/** A month, or the first month of what is only known roughly. */
type Point = { year: number; month: number; exact: boolean }

const month = (year: string | number, value: string | number): Point | null => {
  const number = Number(value)
  return number >= 1 && number <= 12 ? { year: Number(year), month: number, exact: true } : null
}
const named = (year: string | number, name: string) => month(year, MONTHS.get(name) ?? 0)
const onlyYear = (year: string | number): Point => ({ year: Number(year), month: 1, exact: false })

const Y = String.raw`(?<!\d)((?:19|20)\d{2})(?!\d)`
const M = String.raw`(?<![\d.,])(\d{1,2})`
const TO = String.raw`\s*(?:[-–—]|to|bis)\s*`

type Rule = [RegExp, (m: string[], thisYear: number) => Array<Point | null>]

/** The first rule that matches at the earliest place wins. */
const RULES: Rule[] = [
  [new RegExp(String.raw`${Y}\s*[年년]\s*(\d{1,2})\s*[月월]`, 'gu'), (m) => [month(m[1], m[2])]],
  // 2021-03 and 2021-03-15, but 2019-21 is two years.
  [
    new RegExp(String.raw`${Y}[-./](\d{1,2})(?:[-./]\d{1,2})?(?!\d)`, 'gu'),
    (m) => [
      month(m[1], m[2]),
      ...(Number(m[2]) > 12 ? [onlyYear(m[1]), onlyYear(m[1].slice(0, 2) + m[2])] : []),
    ],
  ],
  // Jan - Mar 2021, 03 - 06/2021
  [
    new RegExp(String.raw`(\p{L}{3,})\.?${TO}(\p{L}{3,})\.?\s+${Y}`, 'gu'),
    (m) => (named(m[3], m[1]) && named(m[3], m[2]) ? [named(m[3], m[1]), named(m[3], m[2])] : []),
  ],
  [
    new RegExp(String.raw`${M}${TO}(\d{1,2})[./]${Y}`, 'gu'),
    (m) => [month(m[3], m[1]), month(m[3], m[2])],
  ],
  // 15.03.2021 and 03/15/2021; when both could be the month, the day is first.
  [
    new RegExp(String.raw`${M}\s?[-./]\s?(\d{1,2})\s?[-./]\s?${Y}`, 'gu'),
    (m) => [month(m[3], m[2]) ?? month(m[3], m[1])],
  ],
  [new RegExp(String.raw`${M}\s?[-./]\s?${Y}`, 'gu'), (m) => [month(m[2], m[1])]],
  [
    new RegExp(String.raw`(?<![\d./])(\d{1,2})/(\d{2})(?![\d/])`, 'gu'),
    (m, thisYear) => [month(longYear(m[2], thisYear), m[1])],
  ],
  // March 2021, Mar. 15, 2021, marzo de 2021, Sept '17
  [
    new RegExp(
      String.raw`(\p{L}{3,})\.?,?\s*(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(?:del?\s+|of\s+)?['’]?(?:${Y}|(\d{2})(?!\d))`,
      'gu'
    ),
    (m, thisYear) => [named(m[2] ?? longYear(m[3], thisYear), m[1])],
  ],
  [new RegExp(String.raw`${Y}[,.]?\s+(?:m\.\s*)?(\p{L}{3,})`, 'gu'), (m) => [named(m[1], m[2])]],
  [
    new RegExp(String.raw`(?<!\p{L})q([1-4])\s*[-/]?\s*${Y}`, 'gu'),
    (m) => [{ year: Number(m[2]), month: Number(m[1]) * 3 - 2, exact: false }],
  ],
  [new RegExp(Y, 'gu'), (m) => [onlyYear(m[1])]],
]

function longYear(short: string, thisYear: number) {
  const year = Math.floor(thisYear / 100) * 100 + Number(short)
  return year > thisYear + 1 ? year - 100 : year
}

export type CvPeriod = {
  start: Point | null
  end: Point | null
  /** It says so: "present", "since 2019". */
  ongoing: boolean
}

/** Reads one date or a range. All null when there is none in the text. */
export function readPeriod(value: string, now: Date): CvPeriod {
  const text = fold(value).slice(0, 200)
  const latest = now.getUTCFullYear() + PROFILE_LIMITS.studyYearsAhead
  const points: Point[] = []
  let from = 0
  while (points.length < 2) {
    let best: { index: number; end: number; points: Point[] } | null = null
    for (const [pattern, read] of RULES) {
      pattern.lastIndex = from
      for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
        if (best && match.index >= best.index) break
        const found = read(match, now.getUTCFullYear()).filter((point) => point !== null)
        if (found.length) {
          best = { index: match.index, end: pattern.lastIndex, points: found }
          break
        }
        pattern.lastIndex = match.index + 1
      }
    }
    if (!best) break
    from = best.end
    points.push(...best.points)
  }

  const [start = null, end = null] = points.filter(
    ({ year }) => year >= PROFILE_LIMITS.earliestYear && year <= latest
  )
  NOW.lastIndex = 0
  const ongoing = !end && (NOW.test(text) || (start !== null && SINCE.test(text)))
  return { start, end, ongoing }
}

const asMonth = (year: number, number: number) => `${year}-${String(number).padStart(2, '0')}`

export type JobMonths = {
  /** As "2021-03"; empty when it could not be read. */
  startMonth: string
  endMonth: string
  /** Only then does an empty end mean "still there". */
  ongoing: boolean
  /** The CV has years without months. January and December were filled in. */
  onlyYears: boolean
}

export const NO_MONTHS: JobMonths = {
  startMonth: '',
  endMonth: '',
  ongoing: false,
  onlyYears: false,
}

/**
 * The months of a job from what the model gave as its start and end. Either
 * may hold the whole range. What makes no sense comes back empty rather than
 * wrong: a job from the future, or one that ends before it starts.
 */
export function readJobMonths(startText: string, endText: string, now: Date): JobMonths {
  const first = readPeriod(startText, now)
  const second = readPeriod(endText, now)
  const { start } = first
  const end = second.end ?? second.start ?? first.end
  let ongoing = !end && (first.ongoing || second.ongoing)
  if (!start) return NO_MONTHS

  const current = monthOf(now)
  const startMonth = asMonth(start.year, start.month)
  if (startMonth > current) return NO_MONTHS

  let endMonth = ''
  if (end) {
    endMonth = asMonth(end.year, end.exact ? end.month : 12)
    // "2023 - 2026" in the middle of 2026.
    if (!end.exact && end.year === now.getUTCFullYear()) endMonth = current
    if (endMonth > current) {
      // A contract that runs out next year is a job of today.
      endMonth = ''
      ongoing = true
    } else if (endMonth < startMonth) return NO_MONTHS
  }
  const onlyYears = !start.exact || (!!endMonth && !end!.exact)
  return { startMonth, endMonth, ongoing, onlyYears }
}

/** The years of a course. A single year in `whenText` is the one it ended in. */
export function readStudyYears(
  startText: string,
  endText: string,
  whenText: string,
  now: Date
): { startYear: number | null; endYear: number | null } {
  const first = readPeriod(startText, now)
  const second = readPeriod(endText, now)
  const whole = readPeriod(whenText, now)
  let start = first.start?.year ?? null
  let end = (second.end ?? second.start ?? first.end)?.year ?? null
  if (!start && !end && whole.start) {
    if (whole.end || whole.ongoing) {
      start = whole.start.year
      end = whole.end?.year ?? null
    } else end = whole.start.year
  }
  if (start && end && end < start) return { startYear: null, endYear: null }
  return { startYear: start, endYear: end }
}
