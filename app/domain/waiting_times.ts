/**
 * How long something takes when some of it is not over yet.
 *
 * Leaving out the applicants who still wait makes a slow stage look fast: the
 * quick ones are over, the slow ones are not in the number. So everybody
 * counts with the days so far, the way survival is worked out in medicine
 * (Kaplan and Meier): on every day on which somebody left, the share that is
 * still there shrinks by the part that left of those who were there that long.
 */

/**
 * The one threshold for small numbers. Fewer than this are shown as counts,
 * without a percentage and without a slow end, and no sentence is made of them.
 */
export const SMALL_GROUP = 10

/** One applicant's days, and whether that is the end of it. */
export type Stay = { days: number; over: boolean }

/** `more` is true when it takes longer than this, and nobody knows yet how long. */
export type Days = { days: number; more: boolean }

export type Times = {
  /** How many applicants these numbers are about. */
  count: number
  /** How many of them were not over: still waiting, or gone by themselves. */
  unfinished: number
  /** Half had left after this. Null without applicants. */
  half: Days | null
  /** Four in five had left after this, so one in five takes longer. Null for small groups. */
  slow: Days | null
}

/**
 * Those who are not over yet are represented by the ones who have been there
 * longer. When one person would have to stand for more than this many, the
 * answer would be about that person: then it is "more than".
 */
const STANDS_FOR = 3

/** After how many days `part` of them had left (0.5 for the median). */
export function daysUntil(stays: Stay[], part: number): Days | null {
  if (stays.length === 0) return null
  const sorted = [...stays].sort((a, b) => a.days - b.days)
  let there = 1
  let followed = 0
  let index = 0
  while (index < sorted.length) {
    const watched = sorted.length - index
    if ((there * sorted.length) / watched > STANDS_FOR + 1e-9) break
    const { days } = sorted[index]
    let left = 0
    for (; index < sorted.length && sorted[index].days === days; index++) {
      if (sorted[index].over) left++
    }
    there *= 1 - left / watched
    if (there <= 1 - part + 1e-9) return { days, more: false }
    followed = days
  }
  return { days: followed, more: true }
}

export function timesOf(stays: Stay[]): Times {
  // Sorted once: sorting it again below costs next to nothing.
  const sorted = [...stays].sort((a, b) => a.days - b.days)
  return {
    count: sorted.length,
    unfinished: sorted.filter((stay) => !stay.over).length,
    half: daysUntil(sorted, 0.5),
    slow: sorted.length < SMALL_GROUP ? null : daysUntil(sorted, 0.8),
  }
}

/**
 * Whole days that have passed, like an age: then "12 days", "12 days or
 * longer" and "more than 12 days" are all true of 12.7. The small extra is for
 * sums of parts of days.
 */
export const wholeDays = (days: number) => Math.floor(days + 1e-6)

/** "12 days", "under a day". */
export function daysText(days: number) {
  const whole = wholeDays(days)
  if (whole < 1) return 'under a day'
  return whole === 1 ? '1 day' : `${whole.toLocaleString('en-GB')} days`
}

/** The same for a number that may be a lower limit; "–" when there is none. */
export function timeText(time: Days | null) {
  if (!time) return '–'
  if (!time.more) return daysText(time.days)
  return wholeDays(time.days) < 1 ? 'too early to say' : `more than ${daysText(time.days)}`
}

/** "42%", or "3 of 7" when that is all there is. */
export function shareText(part: number, whole: number) {
  if (whole === 0) return '–'
  if (whole < SMALL_GROUP) return `${part} of ${whole}`
  const percent = Math.round((part / whole) * 100)
  if (percent === 0 && part > 0) return 'under 1%'
  // "100%" would say that nobody was left out.
  return `${part < whole ? Math.min(percent, 99) : percent}%`
}
