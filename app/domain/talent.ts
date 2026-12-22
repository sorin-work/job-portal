import { countryName, guessCountry } from './countries.js'
import { companyKey, withoutLegalForm } from './company_key.js'
import { GENERAL_FIELD_LABELS, type GeneralField } from './general_interview.js'
import { REMOVED, maskPersonal, withoutMarks } from './mask.js'
import { totalExperienceMonths, type SkillLevel, type StructuredProfile } from './profile.js'

/**
 * The talent pool: what a company sees of a candidate who has switched on
 * "companies can find me" and has not said yes to that company yet.
 */

/** Everything there is about the candidate; most of it never leaves here. */
export type TalentSource = {
  publicId: string
  fullName: string
  phone: string | null
  headline: string | null
  summary: string | null
  /** "Utrecht, Netherlands"; the city is taken out of the text. */
  location: string | null
  /** ISO code, chosen for the pool by the candidate. */
  country: string | null
  showEmployers: boolean
  showInterviews: boolean
  /** The fields with a valid general interview. */
  generalInterviews: GeneralField[]
  profile: StructuredProfile
}

export type PublicCandidate = {
  id: string
  headline: string | null
  summary: string | null
  country: string | null
  /** Full years of work; null without any job on the profile. */
  experienceYears: number | null
  /**
   * `testPassed` is there for a passed skill test the candidate shows, without
   * its date. Nothing says so when there is none, or one that is kept private.
   */
  skills: Array<{
    name: string
    level: SkillLevel | null
    years: number | null
    testPassed?: true
  }>
  experiences: Array<{
    title: string
    /** Null when the candidate keeps the names of employers to themselves. */
    company: string | null
    startYear: number
    /** Null means "still there". */
    endYear: number | null
    description: string | null
  }>
  /**
   * That there is a valid general interview, by field and if the candidate
   * allows it. Never when, how it went or what was said.
   */
  generalInterviews: string[]
  // Roadmap items 25 (identity badge) and 29 (availability) add their fields
  // here and in publicCandidate below. Never the pay somebody keeps private.
}

/** What people write instead of a company; not worth hiding. */
const NO_COMPANY = /^(?:self[- ]?employed|freelance(?:r)?|independent|various|confidential|none)$/i

/**
 * The only way from a profile to a company in the talent pool. It is an
 * allow-list: a field that is not written down here does not go out, and a
 * test fails when one is added. Free text goes through maskPersonal.
 *
 * Left out on purpose: name, email, phone, CV, user id, the city, months,
 * where a job was, and education, which together with years finds a person.
 */
export function publicCandidate(source: TalentSource, now: Date): PublicCandidate {
  const { profile } = source
  const person = { fullName: source.fullName, phone: source.phone }
  const companies = source.showEmployers
    ? []
    : profile.experiences
        .map((job) => job.company)
        .filter((name) => !NO_COMPANY.test(name.trim()))
        .flatMap((name) => [name, withoutLegalForm(name)])
  // The country may stay, so "Based in [removed], Netherlands".
  const places = (source.location ?? '').split(',').filter((place) => !guessCountry(place))
  const clean = (text: string | null) =>
    text?.trim()
      ? maskPersonal(text.trim(), { ...person, alsoRemove: [...companies, ...places] })
      : null

  return {
    id: source.publicId,
    headline: clean(source.headline),
    summary: clean(source.summary),
    country: source.country ? countryName(source.country) : null,
    ...publicFacts(source, now),
    experiences: profile.experiences.map((job) => ({
      title: clean(job.title) ?? REMOVED,
      company: source.showEmployers ? maskPersonal(job.company, person) : null,
      startYear: yearOf(job.startMonth),
      endYear: job.endMonth ? yearOf(job.endMonth) : null,
      description: clean(job.description),
    })),
    generalInterviews: source.showInterviews
      ? source.generalInterviews.map((field) => GENERAL_FIELD_LABELS[field])
      : [],
  }
}

/** The part of it without free text, which is all that a match score needs. */
export function publicFacts(
  source: TalentSource,
  now: Date
): Pick<PublicCandidate, 'experienceYears' | 'skills'> {
  const { skills, experiences } = source.profile
  return {
    experienceYears: experiences.length
      ? Math.floor(totalExperienceMonths(experiences, now) / 12)
      : null,
    skills: skills
      .filter((skill) => !isWithheldSkill(skill.name, source))
      .map(({ name, level, years, testPassed }) => ({
        name,
        level,
        years,
        // Not the month: together with the skill it could find a person.
        ...(testPassed ? { testPassed: true as const } : {}),
      })),
  }
}

const yearOf = (month: string) => Number(month.slice(0, 4))

/**
 * A skill is free text as well. One with a name or an address in it is not
 * shown and, because a search would confirm it, not found either.
 */
export function isWithheldSkill(name: string, person: { fullName: string; phone: string | null }) {
  const { fullName, phone } = person
  return maskPersonal(name, { fullName, phone, wholeNameOnly: true }).includes(REMOVED)
}

export type TalentCard = Pick<
  PublicCandidate,
  'id' | 'headline' | 'country' | 'experienceYears'
> & {
  skills: PublicCandidate['skills']
  moreSkills: number
  experiences: Array<Omit<PublicCandidate['experiences'][number], 'description'>>
}

const CARD_SKILLS = 8
const CARD_JOBS = 2

/**
 * A line in the list of results. Less than the profile, because opening a
 * profile is what goes to the audit log and a list is not.
 */
export function talentCard(source: TalentSource, now: Date): TalentCard {
  const { id, headline, country, experienceYears, skills, experiences } = publicCandidate(
    source,
    now
  )
  return {
    id,
    headline,
    country,
    experienceYears,
    skills: skills.slice(0, CARD_SKILLS),
    moreSkills: Math.max(0, skills.length - CARD_SKILLS),
    experiences: experiences
      .slice(0, CARD_JOBS)
      .map(({ title, company, startYear, endYear }) => ({ title, company, startYear, endYear })),
  }
}

/**
 * The words the search looks in: only what a company can also read, so that
 * a search for a name or an employer never confirms a guess.
 */
export function talentSearchText(candidate: PublicCandidate): string {
  const parts = [
    candidate.headline,
    candidate.summary,
    ...candidate.skills.map((skill) => skill.name),
    ...candidate.experiences.flatMap((job) => [job.title, job.company, job.description]),
  ]
  return withoutMarks(parts.filter(Boolean).join('\n'))
}

export type CompanyVisibility = {
  name: string
  key: string
  hidden: boolean
  /** In the experience, so hidden unless the candidate says otherwise. */
  worked: boolean
}

/**
 * The companies a candidate hides from: those in their experience, except
 * the ones they let in, and those they added.
 */
export function companyVisibility(
  experiences: Array<{ company: string }>,
  choices: Array<{ name: string; key: string; hidden: boolean }>
): CompanyVisibility[] {
  const list = new Map<string, CompanyVisibility>()
  for (const { company: name } of experiences) {
    const key = companyKey(name)
    if (!key || NO_COMPANY.test(name.trim()) || list.has(key)) continue
    const choice = choices.find((other) => other.key === key)
    list.set(key, { name, key, hidden: choice?.hidden ?? true, worked: true })
  }
  for (const { name, key, hidden } of choices) {
    if (hidden && !list.has(key)) list.set(key, { name, key, hidden, worked: false })
  }
  return [...list.values()]
}

/** Why a profile cannot be switched on yet, or null. */
export function switchOnProblem(input: {
  emailVerified: boolean
  profile: StructuredProfile
}): string | null {
  if (!input.emailVerified) return 'Confirm your email address first.'
  if (!input.profile.skills.length && !input.profile.experiences.length) {
    return 'Add at least one skill or job to your profile first, or there is nothing to find.'
  }
  return null
}

/** "2019 to 2022", "2021 to now", "2020". */
export function formatYears(job: { startYear: number; endYear: number | null }) {
  if (job.endYear === null) return `${job.startYear} to now`
  return job.startYear === job.endYear
    ? String(job.startYear)
    : `${job.startYear} to ${job.endYear}`
}

/** "6 years of experience", "less than a year of experience"; empty without jobs. */
export function formatExperience(years: number | null) {
  if (years === null) return ''
  if (years === 0) return 'less than a year of experience'
  return `${years} ${years === 1 ? 'year' : 'years'} of experience`
}

export const MAX_HIDDEN_COMPANIES = 50
