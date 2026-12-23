import { divideRounded } from './money.js'
import { parseAmount } from './offer.js'

/**
 * Working time in whole minutes and money in hundredths of its currency, like
 * offers. Both are integers from the form to the database: 7.1 hours at 33.30
 * has no exact answer in floating point, and somebody is paid by it.
 */

export const DAY_MINUTES = 24 * 60

/** In hundredths an hour; far above any real rate, and far below what an integer holds. */
export const RATE_MAX = 1_000_000

/**
 * "7:30", "7.5", "7,5" or "8" as minutes. Null for nothing, and undefined for
 * what is not a time or more than `max` minutes, which are those of a day.
 */
export function parseHours(text: string, max = DAY_MINUTES): number | null | undefined {
  const typed = text.trim()
  if (!typed) return null
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(typed)
  const decimal = /^(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(typed)
  let minutes: number
  if (clock) minutes = Number(clock[1]) * 60 + Number(clock[2])
  else if (decimal) {
    const hundredths = Number((decimal[2] ?? '').padEnd(2, '0'))
    minutes = Number(decimal[1]) * 60 + Math.floor((hundredths * 60 + 50) / 100)
  } else return undefined
  return minutes <= max ? minutes : undefined
}

/** "7:30"; with `sign` also "+0:45". Negative time gets a real minus sign. */
export function formatMinutes(minutes: number, options: { sign?: boolean } = {}) {
  const all = Math.abs(minutes)
  const text = `${Math.floor(all / 60)}:${String(all % 60).padStart(2, '0')}`
  if (minutes < 0) return `−${text}`
  return options.sign && minutes > 0 ? `+${text}` : text
}

/** "85.50" or "85,50" as 8550. Null for anything else; "1.000" is not guessed at. */
export function parseRate(typed: string): number | null {
  const rate = parseAmount(typed.replace(',', '.'))
  return rate !== null && rate >= 1 && rate <= RATE_MAX ? rate : null
}

/** 8550 as "€85.50". */
export function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amount / 100)
}

export function formatRate(rate: number, currency: string) {
  return `${formatMoney(rate, currency)} per hour`
}

export type PaidTime = { minutes: number; rate: number }

/** Time at the same rate put together, in the order the rates first appear. */
export function byRate(rows: PaidTime[]): PaidTime[] {
  const minutes = new Map<number, number>()
  for (const row of rows) minutes.set(row.rate, (minutes.get(row.rate) ?? 0) + row.minutes)
  return [...minutes].map(([rate, sum]) => ({ rate, minutes: sum }))
}

/**
 * What the time is worth. Rounded to whole hundredths once per rate, half up, so
 * that every line "12:20 at 33.30" of a week can be checked with a calculator
 * and the lines add up to the total.
 */
export function amountOf(rows: PaidTime[]): number {
  return byRate(rows).reduce((sum, { minutes, rate }) => sum + lineAmount(minutes, rate), 0)
}

export function lineAmount(minutes: number, rate: number) {
  return divideRounded(BigInt(minutes) * BigInt(rate), 60n)
}
