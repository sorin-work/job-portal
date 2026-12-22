import type { RemotePolicy, Seniority } from './job_options.js'
import { totalExperienceMonths, type ProfileExperience, type ProfileSkill } from './profile.js'

/**
 * How well a profile fits an advert. Fixed arithmetic without a model: the
 * same input gives the same number, and every part of it has a reason that
 * can be read.
 *
 * What is left out is left out on purpose. Name, age and education are
 * not even parameters. Location and remote policy may be named as a
 * reason in favour but move no points, because a point for one person is a
 * point against the next. Gaps in a CV and more years than asked for are
 * never mentioned and never cost anything. The level somebody gives their
 * own skill is not used either: it says more about modesty than about skill.
 *
 * A passed skill test the candidate shows only ever adds. A profile without
 * one gets the score it always got, and no reason says that there is none.
 */

/** A tag on an advert, and what the employer asks of it. */
export type JobSkill = {
  /** The tag's slug: equal on an advert and a profile for the same skill. */
  slug: string
  name: string
  required: boolean
  minYears: number | null
}

export const MIN_YEARS = { min: 1, max: 20 } as const

export type MatchJob = {
  skills: JobSkill[]
  seniority: Seniority
  remotePolicy: RemotePolicy
  location: string | null
}

export type MatchProfile = {
  /** From the pool a passed test comes without its month. */
  skills: Array<Pick<ProfileSkill, 'slug' | 'years'> & { testPassed?: string | true }>
  experiences: Array<Pick<ProfileExperience, 'startMonth' | 'endMonth'>>
  /** Instead of the jobs, for a reader who may only know the full years. */
  experienceYears?: number | null
  /** Only known when candidates look at themselves; applications have none. */
  location?: string | null
}

/**
 * Skills are what an advert spells out and what a profile proves best; years
 * are a rough stand-in for seniority. So three quarters against one.
 */
export const SKILLS_WEIGHT = 75
export const EXPERIENCE_WEIGHT = 25

/**
 * The part of the skills' points that nice-to-have skills share when the
 * advert also has required ones. Small enough that a full set of extras does
 * not outweigh one missing must on an advert with up to four of them. (With
 * passed tests on top it can, by a few points.)
 */
export const NICE_TO_HAVE_SHARE = 0.2

/**
 * Having a skill for less time than asked is worth at least this much of
 * it; the rest grows with the years. Two of three years is nearly there,
 * not a missing skill.
 */
export const SKILL_BASE_SHARE = 0.5

/**
 * What unknown years count as: halfway. Counting them as none would punish
 * an empty field, counting them as enough would reward leaving it empty.
 */
export const UNKNOWN_YEARS_SHARE = 0.5

/**
 * How much more a skill with a passed test counts: like a quarter of another
 * skill that the advert asks for and the candidate has. It goes on both sides
 * of the division, so it lifts whoever lacks something, never above somebody
 * who has everything, and nobody needs a test for full marks. A guess that
 * has not been tuned on any data, small because the tests are multiple choice
 * and taken unsupervised.
 */
export const TEST_PASSED_EXTRA = 0.25

/**
 * Years of work behind a level, on the low side: titles mean different
 * things in different companies. A junior advert asks for none.
 */
export const SENIORITY_YEARS: Record<Seniority, number> = { junior: 0, mid: 2, senior: 5, lead: 7 }

/** Typed, so each page finds its own words for its own reader. */
export type MatchReason =
  | {
      type: 'skills'
      /** `any` on adverts that do not tell required from nice to have. */
      group: SkillGroup
      matched: number
      total: number
      missing: string[]
    }
  /** Has the skill, but for less time than asked, or did not say how long. */
  | { type: 'skill_years'; skill: string; years: number | null; minYears: number }
  /** Passed skill tests in what the advert asks for. Never says who has none. */
  | { type: 'tests'; skills: string[] }
  /** `months` is null when the profile lists no jobs. */
  | { type: 'experience'; months: number | null; seniority: Seniority; askedYears: number }
  | { type: 'remote' }
  | { type: 'near'; place: string }

export type SkillGroup = 'required' | 'nice' | 'any'

/** Why there is no score. This is never the same as a score of zero. */
export type MatchUnknown = 'no_profile' | 'no_skills' | 'advert_without_skills'

export type Match =
  | {
      known: true
      /** 0 to 100. Never shown without the reasons. */
      score: number
      /** `partial` when years that the advert asks about are not given. */
      coverage: 'full' | 'partial'
      reasons: MatchReason[]
    }
  | { known: false; why: MatchUnknown }

/**
 * Whether the employer marked any tag. Adverts from before tags could be
 * marked did not, and neither "required" nor "nice to have" would be true.
 */
export function hasMarkedSkills(skills: JobSkill[]) {
  return skills.some((skill) => skill.required || skill.minYears !== null)
}

/** `now` is the day to count to: for an application, the day of applying. */
export function matchScore(job: MatchJob, profile: MatchProfile | null, now: Date): Match {
  if (!job.skills.length) return { known: false, why: 'advert_without_skills' }
  if (!profile) return { known: false, why: 'no_profile' }
  if (!profile.skills.length) return { known: false, why: 'no_skills' }

  const reasons: MatchReason[] = []
  const years = new Map(profile.skills.map((skill) => [skill.slug, skill.years]))
  const tested = new Set(
    profile.skills.filter((skill) => skill.testPassed).map((skill) => skill.slug)
  )
  const required = job.skills.filter((skill) => skill.required)
  const nice = job.skills.filter((skill) => !skill.required)
  let unknownYears = false

  /** The share, 0 to 1, of what a group of skills asks for. */
  const share = (group: SkillGroup, skills: JobSkill[]) => {
    const held = skills.filter((skill) => years.has(skill.slug))
    reasons.push({
      type: 'skills',
      group,
      matched: held.length,
      total: skills.length,
      missing: skills.filter((skill) => !years.has(skill.slug)).map((skill) => skill.name),
    })
    let points = 0
    for (const { slug, name, minYears } of held) {
      const has = years.get(slug) ?? null
      if (minYears === null || (has !== null && has >= minYears)) {
        points += 1
        continue
      }
      if (has === null) unknownYears = true
      reasons.push({ type: 'skill_years', skill: name, years: has, minYears })
      const part = has === null ? UNKNOWN_YEARS_SHARE : has / minYears
      points += SKILL_BASE_SHARE + (1 - SKILL_BASE_SHARE) * part
    }
    const passed = held.filter((skill) => tested.has(skill.slug)).map((skill) => skill.name)
    if (passed.length) reasons.push({ type: 'tests', skills: passed })
    const extra = passed.length * TEST_PASSED_EXTRA
    return (points + extra) / (skills.length + extra)
  }

  let skills: number
  if (required.length && nice.length) {
    skills =
      share('required', required) * (1 - NICE_TO_HAVE_SHARE) +
      share('nice', nice) * NICE_TO_HAVE_SHARE
  } else {
    const group = required.length ? 'required' : hasMarkedSkills(job.skills) ? 'nice' : 'any'
    skills = share(group, job.skills)
  }

  let score = skills * 100
  const askedYears = SENIORITY_YEARS[job.seniority]
  if (askedYears > 0) {
    const months = experienceMonths(profile, now)
    if (months === null) unknownYears = true
    const experience =
      months === null ? UNKNOWN_YEARS_SHARE : Math.min(1, months / (askedYears * 12))
    // Years in another trade are no match, so they only count on top of a
    // skill that fits.
    score = skills > 0 ? skills * SKILLS_WEIGHT + experience * EXPERIENCE_WEIGHT : 0
    reasons.push({ type: 'experience', months, seniority: job.seniority, askedYears })
  }

  if (job.remotePolicy === 'remote') {
    reasons.push({ type: 'remote' })
  } else if (job.location && profile.location && samePlace(job.location, profile.location)) {
    reasons.push({ type: 'near', place: placeParts(job.location)[0] })
  }

  return {
    known: true,
    score: Math.round(score),
    coverage: unknownYears ? 'partial' : 'full',
    reasons,
  }
}

function experienceMonths({ experiences, experienceYears }: MatchProfile, now: Date) {
  if (experienceYears !== undefined) return experienceYears === null ? null : experienceYears * 12
  return experiences.length ? totalExperienceMonths(experiences, now) : null
}

/**
 * Best first, and those without a score in a list of their own: they are
 * unknown, not last. Equal scores keep the order they came in.
 */
export function rankByMatch<T>(items: Array<{ item: T; match: Match }>) {
  const known = items.filter((entry) => entry.match.known)
  const score = ({ match }: { match: Match }) => (match.known ? match.score : 0)
  return {
    known: known.sort((a, b) => score(b) - score(a)),
    unknown: items.filter((entry) => !entry.match.known),
  }
}

/**
 * "Rotterdam" and "Rotterdam, Netherlands" are the same place, "London,
 * Canada" and "London, United Kingdom" are not. Places are free text, so
 * this misses some; then nothing is said, and nothing is lost.
 */
function samePlace(a: string, b: string) {
  const [cityA, ...restA] = placeParts(a).map(plain)
  const [cityB, ...restB] = placeParts(b).map(plain)
  if (!cityA || cityA !== cityB) return false
  return !restA.length || !restB.length || restA.at(-1) === restB.at(-1)
}

function placeParts(place: string) {
  return place
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

function plain(text: string) {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export const APPLICANT_SORTS = ['newest', 'rating', 'match'] as const
export type ApplicantSort = (typeof APPLICANT_SORTS)[number]

/** Newest first unless the employer asks for another order. */
export function parseApplicantSort(value: unknown): ApplicantSort {
  return APPLICANT_SORTS.find((sort) => sort === value) ?? 'newest'
}
