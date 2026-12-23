/**
 * Money is a whole number of hundredths of its currency: 1050 is €10.50.
 * Nothing in the app keeps an amount as a fraction.
 *
 * Offers, rates and invoices all count in hundredths, and so does Stripe for
 * every currency the site offers. A yen has no hundredths and a Kuwaiti dinar
 * has thousandths; before one of those can be added, everything that reads or
 * shows an amount has to learn about it, so until then they are refused.
 */
export function hasHundredths(currency: string) {
  const format = new Intl.NumberFormat('en', { style: 'currency', currency })
  return format.resolvedOptions().maximumFractionDigits === 2
}

/**
 * The one rounding rule: to the nearest whole unit, and a half goes up. Whole
 * numbers all the way, because 1.005 * 100 is 100.49999999999999.
 */
export function divideRounded(dividend: bigint, divisor: bigint): number {
  const doubled = divisor * 2n
  const shifted = dividend * 2n + divisor
  // Integer division cuts towards zero; this one has to go down.
  const rounded = (shifted - (((shifted % doubled) + doubled) % doubled)) / doubled
  const number = Number(rounded)
  if (!Number.isSafeInteger(number)) throw new RangeError('an amount beyond all bounds')
  return number
}

/** A share in basis points: 250 is 2.5 percent. */
export function shareOf(amount: number, basisPoints: number): number {
  return divideRounded(BigInt(amount) * BigInt(basisPoints), 10_000n)
}

/** "2.5" is 250. Null for what is no percentage between 0 and 50. */
export function basisPointsFrom(percent: string): number | null {
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(percent.trim())
  if (!match) return null
  const points = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return points <= 5000 ? points : null
}

/** "2.5%" */
export function percentText(basisPoints: number) {
  return `${basisPoints / 100}%`
}
