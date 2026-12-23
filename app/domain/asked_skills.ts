import type { JobSkill, Match } from './matching.js'

/**
 * What an advert asks for, skill by skill, next to a candidate's own profile.
 * Nothing is compared in here: it only sorts what `matchScore` gave as its
 * reasons, so candidates and companies cannot read two different things.
 *
 * It has no score and says nothing about chances. A skill is "not in your
 * profile", which is all we know: it may well be in the person.
 */

export type AskedSkill = JobSkill & {
  /** `years`: in the profile, but for less time than asked, or without years. */
  standing: 'shown' | 'years' | 'not_in_profile'
  /** What the profile says; only with the standing `years`. */
  years: number | null
  /** The profile shows a passed skill test in it. */
  tested: boolean
}

/** Null when there is nothing to compare: no tags, or a profile without skills. */
export function askedSkills(skills: JobSkill[], match: Match): AskedSkill[] | null {
  if (!match.known) return null
  const missing = new Set<string>()
  const tested = new Set<string>()
  const short = new Map<string, number | null>()
  for (const reason of match.reasons) {
    if (reason.type === 'skills') reason.missing.forEach((name) => missing.add(name))
    if (reason.type === 'tests') reason.skills.forEach((name) => tested.add(name))
    if (reason.type === 'skill_years') short.set(reason.skill, reason.years)
  }
  // The reasons name skills as the advert does, and two skills of one advert
  // never have the same name: that would be the same tag.
  return skills.map((skill) => ({
    ...skill,
    standing: missing.has(skill.name)
      ? 'not_in_profile'
      : short.has(skill.name)
        ? 'years'
        : 'shown',
    years: short.get(skill.name) ?? null,
    tested: tested.has(skill.name),
  }))
}

/**
 * From how many adverts on a count says something. Of two adverts, "asked for
 * by one of them" is only what that advert says already.
 */
export const ENOUGH_ADVERTS = 3
/** A skill that a single advert asks for is not asked for often. */
export const ASKED_OFTEN = 2
export const SKILLS_NAMED = 3

export type OftenAsked = {
  /** The adverts that were counted: those with tags. */
  adverts: number
  skills: Array<{ slug: string; name: string; adverts: number }>
}

/**
 * The skills that are not in the profile and that most of these adverts ask
 * for. Must or nice to have counts the same, except between equal numbers,
 * where the one that more adverts require comes first. Null for too few
 * adverts and for a profile there is nothing to compare with.
 */
export function oftenAsked(adverts: Array<{ skills: JobSkill[]; match: Match }>) {
  const compared = adverts.flatMap(({ skills, match }) => askedSkills(skills, match) ?? [])
  const counted = adverts.filter(({ match }) => match.known).length
  if (counted < ENOUGH_ADVERTS) return null

  const found = new Map<string, OftenAsked['skills'][number] & { required: number }>()
  for (const { slug, name, required, standing } of compared) {
    if (standing !== 'not_in_profile') continue
    const entry = found.get(slug) ?? { slug, name, adverts: 0, required: 0 }
    entry.adverts += 1
    entry.required += Number(required)
    found.set(slug, entry)
  }
  const skills = [...found.values()]
    .filter((skill) => skill.adverts >= ASKED_OFTEN)
    .sort(
      (a, b) =>
        b.adverts - a.adverts || b.required - a.required || a.name.localeCompare(b.name, 'en')
    )
    .slice(0, SKILLS_NAMED)
    .map(({ slug, name, adverts: total }) => ({ slug, name, adverts: total }))
  return { adverts: counted, skills } satisfies OftenAsked
}

/** What the candidate's own page of a skill test knows about it. */
type TestStanding = {
  offered: boolean
  running: boolean
  startFrom: string | null
  validUntil: string | null
  shown: boolean
  results: unknown[]
  questionCount: number
  minutes: number
}

/** What there is to do about a skill test, for the candidate's eyes only. */
export type TestHint =
  | { state: 'running' }
  /** Passed, and companies do not see it: not shown, or not on the profile. */
  | { state: 'not_shown' }
  | { state: 'not_on_profile' }
  | { state: 'open'; questions: number; minutes: number }
  /** Not passed, cut off or run out, and the next try is possible. */
  | { state: 'again' }
  | { state: 'later'; from: string }

/**
 * Null when there is nothing to do: no test, or a pass that is shown. A test
 * says something only about a skill the profile has, so for the others there
 * is a hint only when the test was passed already.
 */
export function testHint(test: TestStanding, inProfile: boolean): TestHint | null {
  if (!inProfile) return test.validUntil ? { state: 'not_on_profile' } : null
  if (test.running) return { state: 'running' }
  if (test.validUntil) return test.shown ? null : { state: 'not_shown' }
  if (!test.offered) return null
  if (test.startFrom) return { state: 'later', from: test.startFrom }
  if (test.results.length) return { state: 'again' }
  return { state: 'open', questions: test.questionCount, minutes: test.minutes }
}
