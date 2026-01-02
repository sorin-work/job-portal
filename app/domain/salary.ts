import { SALARY_PERIODS, type SalaryPeriod } from './job_options.js'

export type SalaryRange = {
  min: number | null
  max: number | null
  currency: string | null
  period: SalaryPeriod | null
}

function amount(value: number, currency: string) {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value)
}

/**
 * "€40,000 to €55,000 per year", "From £30 per hour", "Up to $90,000 per
 * year", or null when the advert gives no salary.
 */
export function formatSalary(range: SalaryRange): string | null {
  const { min, max, currency } = range
  if (!currency || (min === null && max === null)) return null
  const period = SALARY_PERIODS[range.period ?? 'year']

  if (min !== null && max !== null) {
    if (min === max) return `${amount(min, currency)} ${period}`
    return `${amount(min, currency)} to ${amount(max, currency)} ${period}`
  }
  if (min !== null) return `From ${amount(min, currency)} ${period}`
  return `Up to ${amount(max!, currency)} ${period}`
}
