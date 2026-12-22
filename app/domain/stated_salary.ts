import { CURRENCIES, type Currency, type SalaryPeriod } from './job_options.js'

/**
 * Reads the money out of an employer's notes, to check a draft against
 * them. It is strict on purpose: a salary it misses is a field the employer
 * fills in, a salary it imagines is a wrong advert.
 */

export type StatedSalary = {
  min: number | null
  max: number | null
  currency: Currency
  period: SalaryPeriod
}

const SYMBOLS: Record<string, Currency> = {
  '€': 'EUR',
  'euro': 'EUR',
  'euros': 'EUR',
  '£': 'GBP',
  'pound': 'GBP',
  'pounds': 'GBP',
  '$': 'USD',
  'us$': 'USD',
  'dollar': 'USD',
  'dollars': 'USD',
  'lei': 'RON',
  'zł': 'PLN',
}
/** Known, so that "CA$90k" is not read as US dollars. */
const OTHER_CURRENCIES =
  'CAD|AUD|NZD|SGD|HKD|INR|DKK|NOK|CZK|HUF|BGN|BRL|MXN|JPY|CNY|TRY|ZAR|UAH|ILS|AED|(?:C|CA|A|AU|NZ|S|HK)\\$|[¥₹₴₺₪₩]|kr'

const CURRENCY = `(?<!\\p{L})(?:${OTHER_CURRENCIES}|US\\$|[€£$]|(?:${CURRENCIES.join('|')}|euros?|pounds?|dollars?|lei|zł)(?!\\p{L}))`
const NUMBER = `(?<![\\d.,])\\d{1,3}(?:[.,'’ \\u00a0\\u202f]\\d{3})+(?![\\d])|(?<![\\d.,])\\d+(?:[.,]\\d{1,2})?(?!\\d)`
const THOUSANDS = `(?:\\s?k(?!\\p{L}))?`
const NOT_MONEY = `(?!\\s*(?:hours?|hrs|days?|weeks?|months?|years?|people|%))`

const AMOUNT = `(?<c1>${CURRENCY})?\\s?(?<n1>${NUMBER})(?<k1>${THOUSANDS})(?:\\s?(?<c2>${CURRENCY}))?`
const UPPER_END =
  `\\s?(?<link>-|–|—|to|and|bis)\\s?(?<c3>${CURRENCY})?\\s?(?<n2>${NUMBER})(?<k2>${THOUSANDS})` +
  `(?:\\s?(?<c4>${CURRENCY}))?${NOT_MONEY}`

const MONEY = new RegExp(`${AMOUNT}(?:${UPPER_END})?`, 'giu')
const ONE_AMOUNT = new RegExp(AMOUNT, 'iuy')

export type Money = {
  index: number
  text: string
  values: number[]
  /** Null for a currency adverts cannot use, or when there is none. */
  currency: Currency | null
  hasCurrency: boolean
}

function toNumber(text: string) {
  const plain = text.replace(/[ '’\u00a0\u202f]/g, '')
  const decimals = /^(\d+)[.,](\d{1,2})$/.exec(plain)
  return decimals ? Number(`${decimals[1]}.${decimals[2]}`) : Number(plain.replace(/[.,]/g, ''))
}

function toCurrency(text: string): Currency | null {
  const code = CURRENCIES.find((currency) => currency === text.toUpperCase())
  return code ?? SYMBOLS[text.toLowerCase()] ?? null
}

/** Every number or range in a text, with its currency if one is next to it. */
export function readMoney(text: string): Money[] {
  const out: Money[] = []
  let from = 0
  while (from < text.length) {
    MONEY.lastIndex = from
    let match = MONEY.exec(text)
    if (!match) break
    if (match.groups!.n2 !== undefined && !isRange(match, text)) {
      // "65k EUR - 30 days": start again after the first number.
      ONE_AMOUNT.lastIndex = match.index
      match = ONE_AMOUNT.exec(text)!
    }
    from = match.index + match[0].length

    const { c1, c2, c3, c4, n2 } = match.groups!
    const [low, high] = amountsOf(match)
    const names = [c1, c2, c3, c4].filter((name) => name !== undefined)
    const currencies = new Set(names.map(toCurrency))
    out.push({
      index: match.index + match[0].length - match[0].trimStart().length,
      text: match[0].trim(),
      values: n2 === undefined ? [low] : [low, high],
      currency: currencies.size === 1 ? [...currencies][0] : null,
      hasCurrency: names.length > 0,
    })
  }
  return out
}

function amountsOf(match: RegExpExecArray): [number, number] {
  const { n1, k1, n2, k2 } = match.groups!
  const first = toNumber(n1)
  // "65-80k": the k is meant for both.
  const low = first * (k1 || (k2 && first < 1000) ? 1000 : 1)
  return [low, n2 === undefined ? low : toNumber(n2) * (k2 ? 1000 : 1)]
}

function isRange(match: RegExpExecArray, text: string) {
  const [low, high] = amountsOf(match)
  if (high < low) return false
  const isAnd = match.groups!.link.toLowerCase() === 'and'
  return !isAnd || /between\s*$/i.test(text.slice(0, match.index))
}

const SALARY_WORDS =
  /(?<!\p{L})(?:salary|salaries|pay|pays|paying|paid|wages?|compensation|remuneration|gross|offer|offers|offering|gehalt|brutto|salaire|salario|salariu)(?!\p{L})/iu
const OTHER_MONEY =
  /(?<!\p{L})(?:budgets?|funding|funded|revenues?|turnover|sales|raised|raise|investments?|invested|investors?|seed|series|grants?|bonus|bonuses|vouchers?|stipend|allowance|equity|stock|shares|relocation|training|courses?|quota|targets?|deals?|portfolio|clients?|customers?|users?|arr|mrr|valuation|valued|million|m|bn|billion|laptop|equipment|contracts? worth|prizes?|fees?|costs?|prices?|priced|sells?|sold|charges?|charged|subscriptions?|savings?|saves?)(?!\p{L})/iu

const PERIODS: Array<[SalaryPeriod | 'other', RegExp]> = [
  [
    'year',
    /(?:per|a|each|\/)\s?(?:year|yr|annum|y)(?!\p{L})|(?<!\p{L})(?:p\.\s?a\.|pa(?!\p{L})|annual|annually|yearly|jährlich|pro jahr)/iu,
  ],
  [
    'month',
    /(?:per|a|each|\/)\s?(?:month|mo|mth)(?!\p{L})|(?<!\p{L})(?:monthly|p\.\s?m\.|pro monat|monatlich)/iu,
  ],
  [
    'hour',
    /(?:per|an|a|each|\/)\s?(?:hour|hr|h)(?!\p{L})|(?<!\p{L})(?:hourly|pro stunde|p\.\s?h\.)/iu,
  ],
  [
    'other',
    /(?:per|a|each|\/)\s?(?:day|d|week|wk)(?!\p{L})|(?<!\p{L})(?:daily|weekly|day rate)(?!\p{L})/iu,
  ],
]

/** The period named first, or null. "40 hours a week" says nothing about pay. */
function periodIn(clause: string): SalaryPeriod | 'other' | null {
  const text = clause.replace(
    /(?<!\p{L})(?:hours?|hrs?|h|days?|times?)\s?(?:per|an?|\/)\s?(?:week|wk|day|month)(?!\p{L})/giu,
    ' '
  )
  const found = PERIODS.map(([period, words]) => ({ period, at: text.search(words) }))
    .filter(({ at }) => at !== -1)
    .sort((a, b) => a.at - b.at)
  return found[0]?.period ?? null
}

/** "up to €80k" on its own is still nothing but an amount. */
const AROUND_AMOUNT =
  /(?<!\p{L})(?:up to|from|around|about|approx|circa|ca|max|min|maximum|minimum|at least|at most|starting at)(?!\p{L})/giu

/** Less than this is a price or a slip, not somebody's pay. */
const LOWEST: Record<SalaryPeriod, number> = { year: 1000, month: 100, hour: 1 }

/** Without a period, only an amount nobody earns in a month is clear. */
const SURELY_YEARLY = 20_000
const MONTHLY_PAY_IS_SMALLER: Currency[] = ['EUR', 'GBP', 'USD', 'CHF']

/**
 * The salaries the notes state in full: an amount, its currency and what
 * period it is for.
 */
export function statedSalaries(notes: string): StatedSalary[] {
  const found = new Map<string, StatedSalary>()
  for (const line of notes.split(/\n|;|(?<=[.!?])\s+/)) {
    for (const clause of line.split(/,\s+|\s\+\s|\s&\s|\splus\s|\s\|\s|\s[•·]\s/i)) {
      const saysSalary = SALARY_WORDS.test(clause)
      if (!saysSalary && OTHER_MONEY.test(clause)) continue

      for (const money of readMoney(clause)) {
        const { currency, values } = money
        if (!currency) continue
        const before = clause.slice(0, money.index)
        const after = clause.slice(money.index + money.text.length)
        const near = periodIn(after) ?? periodIn(before)
        const fromLine = periodIn(line)
        const stated = near ?? (fromLine === 'other' ? null : fromLine)
        const alone = !/\p{L}/u.test((before + after).replace(AROUND_AMOUNT, ' '))
        if (!saysSalary && !stated && !alone && values.length === 1) continue

        const yearly =
          Math.min(...values) >= SURELY_YEARLY && MONTHLY_PAY_IS_SMALLER.includes(currency)
        const period = stated ?? (yearly ? 'year' : null)
        if (!period || period === 'other') continue
        // The fields take whole numbers only.
        if (values.some((value) => !Number.isInteger(value) || value < LOWEST[period])) continue
        if (Math.max(...values) > 10_000_000) continue

        const upTo = /(?:up to|max\.?|maximum|at most|bis(?: zu)?|until|<)\s*$/i.test(before)
        const atLeast =
          /(?:from|min\.?|minimum|at least|starting at|starts at|ab|>)\s*$/i.test(before) ||
          /^\s?\+/.test(after)
        const salary: StatedSalary = {
          min: upTo && values.length === 1 ? null : values[0],
          max: atLeast && values.length === 1 ? null : values.at(-1)!,
          currency,
          period,
        }
        found.set(JSON.stringify(salary), salary)
      }
    }
  }
  return [...found.values()]
}
