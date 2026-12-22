import type { MatchProfile } from './matching.js'
import { tagSlug } from './slug.js'
import { publicFacts, type TalentSource } from './talent.js'

/**
 * The shortlist of an advert: its applicants and the people from the talent
 * pool who have something it asks for, compared by the same rule.
 */

export const SHORTLIST_PARTS = ['everyone', 'applicants', 'pool'] as const
export type ShortlistPart = (typeof SHORTLIST_PARTS)[number]

export function parseShortlistPart(value: unknown): ShortlistPart {
  return SHORTLIST_PARTS.find((part) => part === value) ?? 'everyone'
}

/**
 * What somebody from the pool is compared by: only what the company can read
 * of them anyway. Months would be more exact, but a score or a reason made
 * from them would give away what the profile keeps back, and so would a skill
 * that is not shown.
 */
export function poolMatchProfile(source: TalentSource, now: Date): MatchProfile {
  const { skills, experienceYears } = publicFacts(source, now)
  return {
    skills: skills.map(({ name, years, testPassed }) => ({
      slug: tagSlug(name),
      years,
      ...(testPassed ? { testPassed } : {}),
    })),
    experiences: [],
    experienceYears,
  }
}
