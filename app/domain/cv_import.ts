/**
 * Suggestions for a profile, read from a CV, and how they compare with what
 * the profile has. Reading the answer of the model is in cv_answer.ts.
 */

import type {
  ProfileEducation,
  ProfileExperience,
  ProfileSkill,
  SkillLevel,
  StructuredProfile,
} from '#domain/profile'
import { tagSlug } from '#domain/slug'
import { words } from '#domain/words'

/** The same as in the validator of the profile form. */
export const BASIC_LIMITS = { headline: 140, location: 120, summary: 5000 } as const
export type BasicField = keyof typeof BASIC_LIMITS
export const BASIC_FIELDS = Object.keys(BASIC_LIMITS) as BasicField[]

/** What the candidate should look at twice. */
export type CvNote = 'not_in_cv' | 'incomplete' | 'only_years' | 'no_start' | 'no_end'

export type SuggestedSkill = { name: string; level: SkillLevel | null; years: number | null }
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

export type CvSuggestions = Record<BasicField, string | null> & {
  skills: SuggestedSkill[]
  experiences: SuggestedJob[]
  educations: SuggestedStudy[]
  /** How many entries the model named that the CV does not. */
  invented: number
}

export function isEmpty(suggestions: CvSuggestions) {
  const { skills, experiences, educations } = suggestions
  return (
    BASIC_FIELDS.every((field) => !suggestions[field]) &&
    skills.length + experiences.length + educations.length === 0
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
  skills: Array<ReviewItem<SuggestedSkill, ProfileSkill>>
  experiences: Array<ReviewItem<JobValues, ProfileExperience>>
  educations: Array<ReviewItem<StudyValues, ProfileEducation>>
  /** Names of what the profile has already, in the words of the profile. */
  known: string[]
  invented: number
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
  const takeSkill = free(profile.skills)
  const takeJob = free(profile.experiences)
  const takeStudy = free(profile.educations)

  return {
    basics,
    skills: compare(
      'skill',
      suggestions.skills.map((skill) => {
        const current = takeSkill((entry) => entry.slug === tagSlug(skill.name))
        // The spelling of the candidate stays.
        const values = current ? { ...skill, name: current.name } : skill
        return { values, notes: [], current }
      }),
      (skill) => skill.name
    ),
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
    known,
    invented: suggestions.invented,
  }
}
