import type { LlmPurpose, LlmUsage } from '#domain/llm'

/**
 * What calls to a model cost. Everything is in US dollars, because that is
 * what nearly every provider charges in, and in whole numbers, because a
 * token costs a fraction of a cent:
 *
 * - a price is in millionths of a dollar per million tokens ($0.15 is 150000)
 * - a cost or a budget is in billionths of a dollar ($1 is 1000000000)
 */
export const DOLLAR = 1_000_000_000
const PRICE_UNIT = 1_000_000

/** Dollars per million tokens. */
export const LLM_PRICE_MAX = 1000
/** Dollars per month. */
export const LLM_BUDGET_MAX = 1_000_000

export const priceFromDollars = (dollars: number) => Math.round(dollars * PRICE_UNIT)
export const priceInDollars = (price: number) => price / PRICE_UNIT
export const costFromDollars = (dollars: number) => Math.round(dollars * DOLLAR)
export const costInDollars = (cost: number) => cost / DOLLAR

export type LlmPrices = { inputPrice: number | null; outputPrice: number | null }

/** From a form, in dollars per million tokens. Empty is unknown. */
export function pricesFrom(form: { inputPrice?: number; outputPrice?: number }): LlmPrices {
  const price = (dollars?: number) => (dollars === undefined ? null : priceFromDollars(dollars))
  return { inputPrice: price(form.inputPrice), outputPrice: price(form.outputPrice) }
}

/** The way back, for the form and the audit log. */
export function pricesInDollars({ inputPrice, outputPrice }: LlmPrices): LlmPrices {
  const dollars = (price: number | null) => (price === null ? null : priceInDollars(price))
  return { inputPrice: dollars(inputPrice), outputPrice: dollars(outputPrice) }
}

/**
 * The cost of one call, rounded up, or null when it cannot be known: no
 * price was entered, or the server did not count the tokens. Unknown is not
 * zero. Only a model that costs nothing is free without a count.
 */
export function callCost(usage: LlmUsage, prices: LlmPrices): number | null {
  const part = (tokens: number | null, price: number | null) => {
    // An embedding model writes nothing, whatever that would cost.
    if (price === 0 || tokens === 0) return 0n
    return tokens === null || price === null ? null : BigInt(tokens) * BigInt(price)
  }
  const input = part(usage.inputTokens, prices.inputPrice)
  const output = part(usage.outputTokens, prices.outputPrice)
  if (input === null || output === null) return null
  return Number((input + output + 999n) / 1000n)
}

export function isFree(prices: LlmPrices) {
  return prices.inputPrice === 0 && prices.outputPrice === 0
}

/**
 * How a call can end. `answered`, or one of the reasons of LlmFailed. After
 * these a model has probably worked, and somebody may charge for it. A wrong
 * key or a server that is down costs nothing.
 */
export const OUTCOMES_THAT_MAY_COST = ['answered', 'timeout', 'empty', 'token_limit', 'refused']

/** From here on the owners are warned. */
export const BUDGET_WARNING = 0.8

export type BudgetLevel = 'ok' | 'warning' | 'reached'

/** A budget of nothing is used up from the start. Null is no limit. */
export function budgetLevel(spent: number, amount: number | null): BudgetLevel {
  if (amount === null) return 'ok'
  if (spent >= amount) return 'reached'
  return spent >= amount * BUDGET_WARNING ? 'warning' : 'ok'
}

/**
 * What a company's own model is used for. A purpose that is not in here
 * always goes to the site's: reading CVs belongs to no company, and a new
 * purpose may need another kind of model than the one a company brought.
 */
export const OWN_MODEL_PURPOSES: LlmPurpose[] = [
  'interview',
  'scoring',
  'drafting',
  'rejection',
  'advert_question',
]

/** Seconds that the site waits for a company's own model. */
export const OWN_TIMEOUT_MAX = 120

/** Budgets go by calendar month in UTC, "2026-12". */
export function monthOf(date: Date) {
  return date.toISOString().slice(0, 7)
}

export function monthRange(month: string) {
  const [year, number] = month.split('-').map(Number)
  return { from: new Date(Date.UTC(year, number - 1)), to: new Date(Date.UTC(year, number)) }
}

/** The month in an address, or the current one when it makes no sense. */
export function parseMonth(value: unknown, now: Date) {
  const current = monthOf(now)
  return typeof value === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(value) && value <= current
    ? value
    : current
}

/** This month and the ones before it, newest first. */
export function lastMonths(now: Date, count: number) {
  return Array.from({ length: count }, (_, back) =>
    monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back)))
  )
}

export function monthText(month: string) {
  return monthRange(month).from.toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** "1 January 2027", the day the budget starts again. */
export function resetText(month: string) {
  return monthRange(month).to.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** "$1,234.56". An amount below a cent says so instead of showing zero. */
export function moneyText(cost: number) {
  if (cost > 0 && cost < DOLLAR / 100) return 'less than $0.01'
  const dollars = costInDollars(cost).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `$${dollars}`
}

/** One line of a usage page. */
export type UsageRow = {
  calls: number
  failed: number
  /** Null when no server said anything. */
  inputTokens: number | null
  outputTokens: number | null
  /** Answers whose server did not count. */
  uncounted: number
  cost: number
  /** Calls that may have cost something nobody knows. */
  unknownCost: number
}

export function addRows(rows: UsageRow[]): UsageRow {
  const sum = (key: keyof UsageRow) => rows.reduce((total, row) => total + (row[key] ?? 0), 0)
  const known = (key: 'inputTokens' | 'outputTokens') =>
    rows.some((row) => row[key] !== null) ? sum(key) : null
  return {
    calls: sum('calls'),
    failed: sum('failed'),
    inputTokens: known('inputTokens'),
    outputTokens: known('outputTokens'),
    uncounted: sum('uncounted'),
    cost: sum('cost'),
    unknownCost: sum('unknownCost'),
  }
}

/** "unknown", "1,200", or "at least 1,200" when some servers did not count. */
export function tokensText(tokens: number | null, uncounted: number) {
  if (tokens === null) return 'unknown'
  const text = tokens.toLocaleString('en-US')
  return uncounted > 0 ? `at least ${text}` : text
}

/** The same for money. */
export function costText({ cost, unknownCost }: Pick<UsageRow, 'cost' | 'unknownCost'>) {
  if (unknownCost === 0) return moneyText(cost)
  return cost === 0 ? 'unknown' : `at least ${moneyText(cost)}`
}
