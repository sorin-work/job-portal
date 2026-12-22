import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type Application from '#models/application'
import type { AvailabilityFilter } from '#domain/availability'

const START = "(applications.preferences->>'availableFrom')::date"
const HOURS = "(applications.preferences->>'hoursPerWeek')::int"

/**
 * Leaves out the applicants whose answers do not fit. The ones who gave no
 * answer stay, after those who fit, so nobody is dropped for an optional
 * question. Call it before other sorting is added: this order comes first.
 */
export function applyAvailabilityFilter(
  query: ModelQueryBuilderContract<typeof Application>,
  filter: AvailabilityFilter
) {
  const asked: string[] = []
  if (filter.startBy !== null) {
    query.whereRaw(`(${START} is null or ${START} <= ?::date)`, [filter.startBy])
    asked.push(START)
  }
  if (filter.minHours !== null) {
    query.whereRaw(`(${HOURS} is null or ${HOURS} >= ?)`, [filter.minHours])
    asked.push(HOURS)
  }
  if (asked.length) {
    query.orderByRaw(
      `case when ${asked.map((column) => `${column} is null`).join(' or ')} then 1 else 0 end`
    )
  }
  return query
}
