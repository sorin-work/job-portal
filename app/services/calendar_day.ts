import { DateTime } from 'luxon'

/**
 * For `@column()`: a calendar day as "2027-03-01". The driver answers a date
 * of the server's time zone, which is no moment and must not become one.
 */
export const calendarDay = {
  consume: (value: Date | string | null) =>
    value instanceof Date ? DateTime.fromJSDate(value).toISODate() : value,
}
