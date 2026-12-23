/**
 * The structured part of a candidate's profile: skills, jobs and education.
 * Months travel as "2021-03" everywhere outside the database, so no time
 * zone can move a job into another month.
 */

export const PROFILE_SOURCES = ['manual', 'cv', 'github', 'linkedin'] as const
/** Who filled an entry in: the candidate, or a suggestion from somewhere else. */
export type ProfileSource = (typeof PROFILE_SOURCES)[number]
/** Where suggestions can come from. */
export type ImportSource = Exclude<ProfileSource, 'manual'>

export const SKILL_LEVELS = {
  1: 'Beginner',
  2: 'Intermediate',
  3: 'Advanced',
  4: 'Expert',
} as const
export type SkillLevel = keyof typeof SKILL_LEVELS

export type ProfileSkill = {
  id: number
  tagId: number
  /** The tag's slug: equal on an advert and a profile for the same skill. */
  slug: string
  /** As the candidate wrote it. */
  name: string
  level: SkillLevel | null
  years: number | null
  source: ProfileSource
  /**
   * The month of a passed skill test, "2026-11", while it is valid and the
   * candidate shows it. Left out otherwise, whatever the reason: no code
   * that reads a profile can tell a failed test from none.
   */
  testPassed?: string
}

export type ProfileExperience = {
  id: number
  title: string
  company: string
  location: string | null
  startMonth: string
  /** Null means "still there". */
  endMonth: string | null
  description: string | null
  source: ProfileSource
}

export type ProfileEducation = {
  id: number
  school: string
  degree: string | null
  field: string | null
  startYear: number | null
  endYear: number | null
  source: ProfileSource
}

export type ProfileLink = {
  id: number
  url: string
  /**
   * The month in which the candidate signed in to the GitHub account that the
   * link leads to, "2026-12". Left out for a link nobody has checked.
   */
  confirmed?: string
}

export type StructuredProfile = {
  skills: ProfileSkill[]
  experiences: ProfileExperience[]
  educations: ProfileEducation[]
  /** Left out when there are none, as in copies from before there were links. */
  links?: ProfileLink[]
}

export const PROFILE_LIMITS = {
  skills: 50,
  experiences: 30,
  educations: 20,
  links: 10,
  skillName: 40,
  skillYears: 60,
  /** Job title, company, location, degree and field of study. */
  shortText: 120,
  school: 160,
  description: 3000,
  earliestYear: 1940,
  /** Studies may end in the future; jobs may not. */
  studyYearsAhead: 10,
} as const

/** What is wrong with an entry, and the field to show it at. */
export type ProfileProblem = { field: string; message: string }

/**
 * Skills are matched by slug, and a slug only has letters a to z and
 * digits. Without any, every such name would end up as the same tag.
 */
export function skillProblem(input: { name: string }): ProfileProblem | null {
  if (/[a-z0-9]/i.test(input.name.normalize('NFKD'))) return null
  return { field: 'name', message: 'Write the skill with Latin letters or digits.' }
}

export function isMonth(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export function monthOf(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export function experienceProblem(
  input: { startMonth: string; endMonth?: string | null },
  now: Date
): ProfileProblem | null {
  const { startMonth, endMonth } = input
  const earliest = `${PROFILE_LIMITS.earliestYear}-01`
  // The same format all over, so comparing the text compares the months.
  if (!isMonth(startMonth) || startMonth < earliest) {
    return { field: 'startMonth', message: 'Give the month and the year you started.' }
  }
  if (startMonth > monthOf(now)) {
    return { field: 'startMonth', message: 'The start is in the future.' }
  }
  if (!endMonth) return null
  if (!isMonth(endMonth)) {
    return {
      field: 'endMonth',
      message: 'Give the month and the year, or leave both empty if you still work there.',
    }
  }
  if (endMonth < startMonth) {
    return { field: 'endMonth', message: 'The end is before the start.' }
  }
  if (endMonth > monthOf(now)) {
    return {
      field: 'endMonth',
      message: 'The end is in the future. Leave it empty if you still work there.',
    }
  }
  return null
}

export function educationProblem(
  input: { startYear?: number | null; endYear?: number | null },
  now: Date
): ProfileProblem | null {
  const latest = now.getUTCFullYear() + PROFILE_LIMITS.studyYearsAhead
  for (const field of ['startYear', 'endYear'] as const) {
    const year = input[field]
    if (year && (year < PROFILE_LIMITS.earliestYear || year > latest)) {
      return {
        field,
        message: `Give a year between ${PROFILE_LIMITS.earliestYear} and ${latest}.`,
      }
    }
  }
  if (input.startYear && input.endYear && input.endYear < input.startYear) {
    return { field: 'endYear', message: 'The end is before the start.' }
  }
  return null
}

function monthIndex(month: string) {
  const [year, number] = month.split('-').map(Number)
  return year * 12 + number - 1
}

/**
 * How long someone has worked, in months. Months covered by two jobs count
 * once, gaps do not count, and both the first and the last month of a job
 * do: January to March is three months.
 */
export function totalExperienceMonths(
  experiences: Array<Pick<ProfileExperience, 'startMonth' | 'endMonth'>>,
  now: Date
): number {
  const current = monthIndex(monthOf(now))
  const spans = experiences
    .map((job) => ({
      from: monthIndex(job.startMonth),
      to: job.endMonth ? Math.min(monthIndex(job.endMonth), current) : current,
    }))
    .sort((a, b) => a.from - b.from)

  let total = 0
  let counted = Number.NEGATIVE_INFINITY
  for (const span of spans) {
    const from = Math.max(span.from, counted + 1)
    if (span.to < from) continue
    total += span.to - from + 1
    counted = span.to
  }
  return total
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** "6 years 4 months", "1 year", "5 months". */
export function formatDuration(months: number) {
  const years = Math.floor(months / 12)
  const rest = months % 12
  if (!years) return plural(rest, 'month')
  return rest ? `${plural(years, 'year')} ${plural(rest, 'month')}` : plural(years, 'year')
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

/** "2021-03" becomes "Mar 2021". */
export function formatMonth(month: string) {
  const [year, number] = month.split('-').map(Number)
  return `${MONTH_NAMES[number - 1].slice(0, 3)} ${year}`
}

/** "Mar 2021 to Jun 2023", or "Mar 2021 to now". */
export function formatPeriod(job: Pick<ProfileExperience, 'startMonth' | 'endMonth'>) {
  return `${formatMonth(job.startMonth)} to ${job.endMonth ? formatMonth(job.endMonth) : 'now'}`
}

/** "Advanced, 5 years"; empty when neither is known. */
export function formatSkillDetail(skill: Pick<ProfileSkill, 'level' | 'years'>) {
  const parts: string[] = []
  if (skill.level) parts.push(SKILL_LEVELS[skill.level])
  if (skill.years !== null) {
    parts.push(skill.years === 0 ? 'less than a year' : plural(skill.years, 'year'))
  }
  return parts.join(', ')
}

/** "2014 to 2018", "until 2018", "since 2024"; empty without years. */
export function formatStudyYears(study: Pick<ProfileEducation, 'startYear' | 'endYear'>) {
  const { startYear, endYear } = study
  if (startYear && endYear) {
    return startYear === endYear ? String(endYear) : `${startYear} to ${endYear}`
  }
  if (endYear) return `until ${endYear}`
  return startYear ? `since ${startYear}` : ''
}

/**
 * The copy kept on an application. The version says how to read it: raise
 * it when a change to the types above would break pages showing old copies.
 */
export const PROFILE_SNAPSHOT_VERSION = 1
export type ProfileSnapshot = StructuredProfile & { version: number }

export function makeSnapshot(profile: StructuredProfile): ProfileSnapshot {
  return { version: PROFILE_SNAPSHOT_VERSION, ...profile }
}

/**
 * The copy from an application, or null when there is nothing to show: the
 * application is older than the copies, was anonymised, or the profile was
 * empty.
 */
export function readSnapshot(snapshot: ProfileSnapshot | null | undefined) {
  if (snapshot?.version !== PROFILE_SNAPSHOT_VERSION) return null
  const { skills, experiences, educations, links = [] } = snapshot
  return skills.length || experiences.length || educations.length || links.length ? snapshot : null
}
