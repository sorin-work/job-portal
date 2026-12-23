import { DateTime } from 'luxon'

/**
 * Options for a `date` column that is a plain "2027-03-01" in the model too: a
 * day of a timesheet is no moment, and as text it can be compared, used as a
 * key and sent to the page without a time zone getting at it.
 */
export const calendarDay = {
  // The driver makes a date of it, at midnight on the server's clock.
  consume: (value: unknown) =>
    value instanceof Date ? DateTime.fromJSDate(value).toISODate() : value,
}
