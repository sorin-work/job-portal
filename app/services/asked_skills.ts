import CandidateSkill from '#models/candidate_skill'
import Job from '#models/job'
import {
  ENOUGH_ADVERTS,
  askedSkills,
  oftenAsked,
  testHint,
  type AskedSkill,
  type OftenAsked,
  type TestHint,
} from '#domain/asked_skills'
import { fromSitePath, isFromSite } from '#domain/embedded_jobs'
import { parseJobRef } from '#domain/job_ref'
import type { Match } from '#domain/matching'
import type { SkillLevel } from '#domain/profile'
import { testsForSkills } from '#presenters/skill_test_presenter'
import { matchCandidateWithAll } from '#services/match_service'
import { addSkill, updateSkill } from '#services/profile_service'

/**
 * What a candidate reads about the skills an advert asks for, and the way
 * from there to the profile and back. All of it is worked out for the page:
 * nothing is stored or logged, and no company learns that somebody looked.
 */

export type AskedSkillWithTest = AskedSkill & { test: (TestHint & { id: number }) | null }

/** Skill by skill, from the match the page has already. Null: nothing to compare. */
export async function askedOnAdvert(
  job: Job,
  match: Match,
  userId: number
): Promise<AskedSkillWithTest[] | null> {
  const asked = askedSkills(job.skills, match)
  if (!asked) return null
  const inProfile = new Set(
    asked.filter((skill) => skill.standing !== 'not_in_profile').map((skill) => skill.slug)
  )
  const slugs = asked.map((skill) => skill.slug)
  const tests = await testsForSkills(userId, slugs, inProfile)
  return asked.map((skill) => {
    const test = tests.get(skill.slug)
    const hint = test && testHint(test, inProfile.has(skill.slug))
    return { ...skill, test: hint ? { id: test.id, ...hint } : null }
  })
}

/**
 * The same over the saved adverts that are open. Needs their tags and
 * companies loaded. Null when there are too few to say something.
 */
export async function askedOnSaved(
  jobs: Job[],
  userId: number
): Promise<{ emptyProfile: true } | ({ emptyProfile: false } & OftenAsked) | null> {
  const open = jobs.filter(
    (job) => job.isOpen && !job.hiddenAt && !job.company.isSuspended && job.tags.length > 0
  )
  if (open.length < ENOUGH_ADVERTS) return null
  const matches = await matchCandidateWithAll(open, userId)
  if (matches.every((match) => !match.known)) return { emptyProfile: true }
  const often = oftenAsked(open.map((job, i) => ({ skills: job.skills, match: matches[i] })))
  return often && { emptyProfile: false, ...often }
}

export type AdvertToReturnTo = { title: string; company: string; path: string }

/**
 * The advert somebody came to their profile from, as the address names it:
 * `?advert=42`. Only one that anybody can open. `via=site` goes along, so an
 * application after the detour still counts as coming from the company's site.
 */
export async function advertToReturnTo(url: string, advert: unknown) {
  const job = await findAdvert(advert)
  return job && toReturnTo(job, url)
}

function findAdvert(advert: unknown) {
  const ref = typeof advert === 'string' ? parseJobRef(advert) : null
  if (!ref) return null
  return Job.query()
    .withScopes((scopes) => scopes.listed())
    .where('jobs.id', ref.id)
    .preload('company')
    .preload('tags')
    .first()
}

function toReturnTo(job: Job, url: string): AdvertToReturnTo {
  return {
    title: job.title,
    company: job.company.name,
    path: isFromSite(url) ? fromSitePath(job.path) : job.path,
  }
}

/**
 * One skill that an advert asks for, or without an advert one of the
 * candidate's saved ones, with what the profile says about it. Any other word
 * is not found: tags can be skills that only somebody's profile names.
 */
export async function findAskedSkill(
  userId: number,
  slug: string,
  from: { url: string; advert: unknown }
) {
  const job =
    from.advert === undefined
      ? await savedAdvertAsking(userId, slug)
      : await findAdvert(from.advert)
  const skill = job?.skills.find((asked) => asked.slug === slug)
  if (!job || !skill) return null
  const entry = await CandidateSkill.query()
    .where('user_id', userId)
    .whereHas('tag', (tag) => tag.where('slug', slug))
    .first()
  return {
    name: skill.name,
    /** What several saved adverts ask differs, so it is said for one only. */
    minYears: from.advert === undefined ? null : skill.minYears,
    entry: entry && { id: entry.id, name: entry.name, level: entry.level, years: entry.years },
    advert: from.advert === undefined ? null : toReturnTo(job, from.url),
  }
}

function savedAdvertAsking(userId: number, slug: string) {
  return Job.query()
    .withScopes((scopes) => scopes.listed())
    .whereExists((saved) =>
      saved
        .from('saved_jobs')
        .whereColumn('saved_jobs.job_id', 'jobs.id')
        .where('saved_jobs.user_id', userId)
    )
    .whereHas('tags', (tag) => tag.where('slug', slug))
    .preload('company')
    .preload('tags')
    .orderBy('jobs.id')
    .first()
}

/** Adds the skill, or changes the entry that is there under its own spelling. */
export async function saveAskedSkill(
  userId: number,
  asked: NonNullable<Awaited<ReturnType<typeof findAskedSkill>>>,
  input: { level?: number; years?: number }
) {
  const data = { years: input.years, level: input.level as SkillLevel | undefined }
  if (asked.entry) {
    return updateSkill(userId, asked.entry.id, { ...data, name: asked.entry.name })
  }
  return addSkill(userId, { ...data, name: asked.name })
}
