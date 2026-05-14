/**
 * A page number from a query string: a whole number from 1 to max, or 1.
 */
export function parsePage(value: unknown, max = 1000): number {
  const page = Number(value)
  return Number.isInteger(page) && page >= 1 && page <= max ? page : 1
}
