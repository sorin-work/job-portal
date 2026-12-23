/**
 * Suggestions for a profile, and how they compare with what the profile has.
 * They come from a CV (cv_answer.ts reads the answer of the model), from
 * GitHub (github_profile.ts) or from LinkedIn (linkedin_export.ts).
 */

import {
  PROFILE_LIMITS,
  type ProfileEducation,
  type ProfileExperience,
  type ProfileLink,
  type ProfileSkill,
  type SkillLevel,
  type StructuredProfile,
} from '#domain/profile'
import { tagSlug } from '#domain/slug'
import { words } from '#domain/words'

/** The same as in the validator of the profile form. */
export const BASIC_LIMITS = { headline: 140, location: 120, summary: 5000 } as const
export type BasicField = keyof typeof BASIC_LIMITS
export const BASIC_FIELDS = Object.keys(BASIC_LIMITS) as BasicField[]

/** What the candidate should look at twice. */
export type CvNote =
  'not_in_cv' | 'incomplete' | 'only_years' | 'no_start' | 'no_end' | 'small_part'

/** Why GitHub suggests a skill: the repositories it was found in. */
export type SkillEvidence = {
  /** How many are mostly written in it, and in how many more it is a part. */
  main: number
  part: number
  /** Those with most of it, and the share it has of their code in percent. */
  repositories: Array<{ name: string; url: string; share: number }>
  /** When the first of them was created and the last one pushed to. */
  from: string
  until: string
}

type SkillValues = { name: string; level: SkillLevel | null; years: number | null }
export type SuggestedSkill = SkillValues & { evidence?: SkillEvidence; notes?: CvNote[] }
export type SuggestedJob = {
  title: string
  company: string
  location: string | null
  /** Empty when the CV does not say, or not in a way that makes sense. */
  startMonth: string
  endMonth: string | null
  description: string | null
  notes: CvNote[]
}
export type SuggestedStudy = {
  school: string
  degree: string | null
  field: string | null
  startYear: number | null
  endYear: number | null
  notes: CvNote[]
}

/** A GitHub account the candidate signed in to, or a website named there. */
export type SuggestedLink = {
  url: string
  /** The number of the account and the time of signing in; null for a website. */
  githubId: number | null
  confirmedAt: string | null
}

export type CvSuggestions = Record<BasicField, string | null> & {
  skills: SuggestedSkill[]
  experiences: SuggestedJob[]
  educations: SuggestedStudy[]
  /** How many entries the model named that the CV does not. */
  invented: number
  links?: SuggestedLink[]
  /** What was read and what was not, in whole sentences. */
  remarks?: string[]
}

export const NO_SUGGESTIONS: CvSuggestions = {
  headline: null,
  location: null,
  summary: null,
  skills: [],
  experiences: [],
  educations: [],
  invented: 0,
}

export function isEmpty(suggestions: CvSuggestions) {
  const { skills, experiences, educations, links = [] } = suggestions
  return (
    BASIC_FIELDS.every((field) => !suggestions[field]) &&
    skills.length + experiences.length + educations.length + links.length === 0
  )
}

/**
 * A suggestion next to the profile. `current` is the entry it would change,
 * null for a new one. `ticked` is where the box starts: on for what only
 * adds, off for what would replace something the candidate has, and off for
 * what the CV does not say clearly.
 */
export type ReviewItem<Values, Entry> = {
  key: string
  values: Values
  current: Entry | null
  ticked: boolean
  notes: CvNote[]
}

export type BasicValues = Record<BasicField, string | null>
type JobValues = Omit<SuggestedJob, 'notes'>
type StudyValues = Omit<SuggestedStudy, 'notes'>

export type CvReview = {
  basics: Array<{ field: BasicField; value: string; current: string | null; ticked: boolean }>
  skills: Array<ReviewItem<SkillValues, ProfileSkill> & { evidence?: SkillEvidence }>
  experiences: Array<ReviewItem<JobValues, ProfileExperience>>
  educations: Array<ReviewItem<StudyValues, ProfileEducation>>
  links: ReviewLink[]
  /** Names of what the profile has already, in the words of the profile. */
  known: string[]
  invented: number
  remarks: string[]
}

export type ReviewLink = {
  key: string
  url: string
  /** The month of signing in, for a GitHub account. */
  confirmed: string | null
  /** On the profile already, and only the month would be new. */
  current: boolean
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  words(a ?? '').join(' ') === words(b ?? '').join(' ')

const COMPANY_FORMS = new Set(
  'gmbh ag kg ug se ev ltd limited llc llp plc inc corp co company sa sas sarl srl spa bv nv ab as oy aps sp zoo'.split(
    ' '
  )
)
/** "Copperfield" and "Copperfield Payments Ltd" are one place to have worked. */
function samePlace(a: string, b: string) {
  const core = (name: string) => {
    const all = words(name)
    const kept = all.filter((word) => !COMPANY_FORMS.has(word))
    return ` ${(kept.length ? kept : all).join(' ')} `
  }
  const [first, second] = [core(a), core(b)]
  if (first.length < 5 || second.length < 5) return first === second
  return first.startsWith(second) || second.startsWith(first)
}

function sameJob(job: SuggestedJob, entry: ProfileExperience) {
  if (!samePlace(job.company, entry.company)) return false
  if (!job.startMonth) return same(job.title, entry.title)
  const sameStart = job.notes.includes('only_years')
    ? job.startMonth.slice(0, 4) === entry.startMonth.slice(0, 4)
    : job.startMonth === entry.startMonth
  const overlap =
    job.startMonth <= (entry.endMonth ?? '9999') && entry.startMonth <= (job.endMonth ?? '9999')
  return sameStart || (same(job.title, entry.title) && overlap)
}

function sameStudy(study: SuggestedStudy, entry: ProfileEducation) {
  if (!samePlace(study.school, entry.school)) return false
  const unlike = (a: string | null, b: string | null) => !!a && !!b && !same(a, b)
  const sameYears =
    (study.endYear !== null && study.endYear === entry.endYear) ||
    (study.startYear !== null && study.startYear === entry.startYear)
  return sameYears || !(unlike(study.degree, entry.degree) || unlike(study.field, entry.field))
}

/**
 * Puts a suggestion over an entry of the profile. What the CV does not say
 * stays as it is. Null when nothing would change.
 */
function merge<Values extends object>(values: Values, current: Values) {
  const merged = { ...values }
  let changes = false
  let replaces = false
  for (const key of Object.keys(values) as Array<keyof Values>) {
    const [next, before] = [values[key], current[key]]
    const empty = next === null || next === ''
    const alike =
      typeof next === 'string' && typeof before === 'string' ? same(next, before) : next === before
    if (empty || alike) {
      merged[key] = before
      continue
    }
    changes = true
    // No end of a job means "still there", which is something the candidate said.
    if ((before !== null && before !== '') || key === 'endMonth') replaces = true
  }
  return changes ? { merged, replaces } : null
}

/** Compares the suggestions with the profile, for the page that asks. */
export function reviewSuggestions(
  suggestions: CvSuggestions,
  profile: StructuredProfile & BasicValues
): CvReview {
  const known: string[] = []
  const compare = <Values extends object, Entry extends Values & { id: number }>(
    prefix: string,
    items: Array<{ values: Values; notes: CvNote[]; current: Entry | undefined }>,
    nameOf: (entry: Entry) => string
  ) =>
    items.flatMap(({ values, notes, current }, index): Array<ReviewItem<Values, Entry>> => {
      const key = `${prefix}${index}`
      if (!current) {
        const unclear = notes.some((note) => note !== 'only_years')
        return [{ key, values, notes, current: null, ticked: !unclear }]
      }
      const result = merge(values, current)
      if (!result) {
        known.push(nameOf(current))
        return []
      }
      const { merged, replaces } = result
      return [{ key, values: merged, notes, current, ticked: !replaces }]
    })

  const basics = BASIC_FIELDS.flatMap((field) => {
    const value = suggestions[field]
    const current = profile[field] || null
    if (!value || same(value, current)) return []
    return [{ field, value, current, ticked: !current }]
  })

  // An entry of the profile is matched once: two jobs at one company are two.
  const free = <Entry extends { id: number }>(entries: Entry[]) => {
    const left = new Set(entries)
    return (...tests: Array<(entry: Entry) => boolean>) => {
      for (const matches of tests) {
        for (const entry of left) {
          if (!matches(entry)) continue
          left.delete(entry)
          return entry
        }
      }
      return undefined
    }
  }
  let room = PROFILE_LIMITS.skills - profile.skills.length
  const takeSkill = free(profile.skills)
  const takeJob = free(profile.experiences)
  const takeStudy = free(profile.educations)

  return {
    basics,
    skills: compare(
      'skill',
      suggestions.skills.map(({ evidence, notes = [], ...skill }) => {
        const current = takeSkill((entry) => entry.slug === tagSlug(skill.name))
        // The spelling of the candidate stays.
        const values = current ? { ...skill, name: current.name } : skill
        return { values, notes: current ? [] : notes, current }
      }),
      (skill) => skill.name
    ).map((item) => {
      // Only as many ticks as the profile has room for.
      const ticked = item.ticked && (!!item.current || room-- > 0)
      const { evidence } = suggestions.skills[Number(item.key.slice('skill'.length))]
      return { ...item, ticked, ...(evidence ? { evidence } : {}) }
    }),
    experiences: compare(
      'job',
      suggestions.experiences.map((job) => {
        const { notes, ...values } = job
        const current = takeJob(
          (entry) => sameJob(job, entry) && same(job.title, entry.title),
          (entry) => sameJob(job, entry)
        )
        if (!current) return { values, notes, current }
        // Not worth a change: other words for the same work or company, and
        // months that were only filled in.
        values.description = current.description ? null : values.description
        values.company = current.company
        if (notes.includes('only_years') || notes.includes('no_start')) {
          values.startMonth = current.startMonth
          values.endMonth = current.endMonth
        }
        return { values, notes: [], current }
      }),
      (job) => `${job.title} at ${job.company}`
    ),
    educations: compare(
      'study',
      suggestions.educations.map((study) => {
        const { notes, ...values } = study
        const current = takeStudy((entry) => sameStudy(study, entry))
        if (current) values.school = current.school
        return { values, notes: current ? [] : notes, current }
      }),
      (study) => study.school
    ),
    links: reviewLinks(suggestions.links ?? [], profile.links ?? [], known),
    known,
    invented: suggestions.invented,
    remarks: suggestions.remarks ?? [],
  }
}

/** Never ticked: a link says who somebody is, so it is for them to say so. */
function reviewLinks(
  suggested: SuggestedLink[],
  profile: ProfileLink[],
  known: string[]
): ReviewLink[] {
  return suggested.flatMap(({ url, confirmedAt }, index) => {
    const confirmed = confirmedAt?.slice(0, 7) ?? null
    const current = profile.find((link) => link.url === url)
    if (current && (!confirmed || current.confirmed === confirmed)) {
      known.push(url)
      return []
    }
    return [{ key: `link${index}`, url, confirmed, current: !!current }]
  })
}
