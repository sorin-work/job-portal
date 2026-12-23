/**
 * Options for a `bigint` column with an amount in the smallest unit. The
 * driver hands those out as text, because they could be larger than a number
 * holds exactly; an amount of money never is.
 */
export const moneyColumn = {
  consume: (value: unknown) => (value === null || value === undefined ? value : Number(value)),
}
