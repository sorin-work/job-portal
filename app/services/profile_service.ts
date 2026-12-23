import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import User from '#models/user'
import Tag from '#models/tag'
import CandidateSkill from '#models/candidate_skill'
import CandidateExperience from '#models/candidate_experience'
import CandidateEducation from '#models/candidate_education'
import { tagSlug } from '#domain/slug'
import { listedTags } from '#services/tag_service'
import { loadLinks } from '#services/profile_links'
import { refreshTalentProfile } from '#services/talent_service'
import { shownTests } from '#services/skill_test_service'
import {
  PROFILE_LIMITS,
  educationProblem,
  experienceProblem,
  skillProblem,
  type ProfileEducation,
  type ProfileExperience,
  type ProfileProblem,
  type ProfileSkill,
  type ProfileSource,
  type SkillLevel,
  type StructuredProfile,
} from '#domain/profile'

/**
 * Skills, experience and education of a candidate.
 *
 * Every function that changes something takes an optional transaction. With
 * one, it does its work inside and leaves committing to the caller; a
 * ProfileRefused is thrown before anything is written, so the caller can
 * catch it and carry on with the next entry. Lengths are checked by the
 * validators in app/validators/profile.ts, everything else here.
 */

export class ProfileRefused extends Error {
  /** The field of the entry the message belongs to, for the form. */
  readonly field: string

  constructor(problem: ProfileProblem) {
    super(problem.message)
    this.field = problem.field
  }
}

export type SkillInput = {
  name: string
  level?: SkillLevel | null
  years?: number | null
  source?: ProfileSource
}
export type ExperienceInput = {
  title: string
  company: string
  location?: string | null
  startMonth: string
  endMonth?: string | null
  description?: string | null
  source?: ProfileSource
}
export type EducationInput = {
  school: string
  degree?: string | null
  field?: string | null
  startYear?: number | null
  endYear?: number | null
  source?: ProfileSource
}

/**
 * The newest first: jobs that go on before those that ended, and the
 * strongest skills before the rest.
 */
export async function loadStructuredProfile(
  userId: number,
  trx?: TransactionClientContract
): Promise<StructuredProfile> {
  const profiles = await loadStructuredProfiles([userId], trx)
  return profiles.get(userId)!
}

/** The same for several people at once, with an empty profile for the rest. */
export async function loadStructuredProfiles(
  userIds: number[],
  trx?: TransactionClientContract
): Promise<Map<number, StructuredProfile>> {
  const client = { client: trx }
  const skills = await CandidateSkill.query(client)
    .whereIn('user_id', userIds)
    .preload('tag')
    .orderByRaw('level desc nulls last, years desc nulls last, lower(name), id')
  const experiences = await CandidateExperience.query(client)
    .whereIn('user_id', userIds)
    .orderByRaw('end_month desc nulls first, start_month desc, id')
  const educations = await CandidateEducation.query(client)
    .whereIn('user_id', userIds)
    .orderByRaw('end_year desc nulls first, start_year desc nulls last, id')

  const profiles = new Map<number, StructuredProfile>(
    userIds.map((id) => [id, { skills: [], experiences: [], educations: [] }])
  )
  const tests = await shownTests(userIds, trx)
  for (const row of skills) {
    const testPassed = tests.get(row.userId)?.get(row.tag.slug)
    profiles
      .get(row.userId)!
      .skills.push(testPassed ? { ...toSkill(row), testPassed } : toSkill(row))
  }
  for (const row of experiences) profiles.get(row.userId)!.experiences.push(toExperience(row))
  for (const row of educations) profiles.get(row.userId)!.educations.push(toEducation(row))
  for (const [userId, links] of await loadLinks(userIds, trx)) profiles.get(userId)!.links = links
  return profiles
}

export async function addSkill(userId: number, input: SkillInput, trx?: TransactionClientContract) {
  return changeProfile(userId, trx, async (client) => {
    await checkSkill(userId, input, client)
    await checkRoom(CandidateSkill, userId, PROFILE_LIMITS.skills, 'name', 'skills', client)
    const [tag] = await Tag.findOrCreateMany([input.name], client)
    const skill = await CandidateSkill.create(
      { userId, tagId: tag.id, ...skillAttributes(input) },
      { client }
    )
    skill.$setRelated('tag', tag)
    return toSkill(skill)
  })
}

export async function updateSkill(
  userId: number,
  id: number,
  input: SkillInput,
  trx?: TransactionClientContract
) {
  return changeProfile(userId, trx, async (client) => {
    const skill = await findEntry(CandidateSkill, userId, id, client)
    await checkSkill(userId, input, client, id)
    const previous = skill.tagId
    const [tag] = await Tag.findOrCreateMany([input.name], client)
    await skill.merge({ tagId: tag.id, ...skillAttributes(input) }).save()
    if (tag.id !== previous) await Tag.deleteUnused([previous], client)
    skill.$setRelated('tag', tag)
    return toSkill(skill)
  })
}

export async function removeSkill(userId: number, id: number, trx?: TransactionClientContract) {
  return changeProfile(userId, trx, async (client) => {
    const skill = await findEntry(CandidateSkill, userId, id, client)
    await skill.delete()
    await Tag.deleteUnused([skill.tagId], client)
  })
}

export async function addExperience(
  userId: number,
  input: ExperienceInput,
  trx?: TransactionClientContract
) {
  return changeProfile(userId, trx, async (client) => {
    refuse(experienceProblem(input, new Date()))
    await checkRoom(
      CandidateExperience,
      userId,
      PROFILE_LIMITS.experiences,
      'title',
      'jobs',
      client
    )
    return toExperience(
      await CandidateExperience.create({ userId, ...experienceAttributes(input) }, { client })
    )
  })
}

export async function updateExperience(
  userId: number,
  id: number,
  input: ExperienceInput,
  trx?: TransactionClientContract
) {
  return changeProfile(userId, trx, async (client) => {
    const experience = await findEntry(CandidateExperience, userId, id, client)
    refuse(experienceProblem(input, new Date()))
    return toExperience(await experience.merge(experienceAttributes(input)).save())
  })
}

export async function removeExperience(
  userId: number,
  id: number,
  trx?: TransactionClientContract
) {
  return changeProfile(userId, trx, async (client) => {
    const experience = await findEntry(CandidateExperience, userId, id, client)
    await experience.delete()
  })
}

export async function addEducation(
  userId: number,
  input: EducationInput,
  trx?: TransactionClientContract
) {
  return changeProfile(userId, trx, async (client) => {
    refuse(educationProblem(input, new Date()))
    await checkRoom(
      CandidateEducation,
      userId,
      PROFILE_LIMITS.educations,
      'school',
      'entries',
      client
    )
    return toEducation(
      await CandidateEducation.create({ userId, ...educationAttributes(input) }, { client })
    )
  })
}

export async function updateEducation(
  userId: number,
  id: number,
  input: EducationInput,
  trx?: TransactionClientContract
) {
  return changeProfile(userId, trx, async (client) => {
    const education = await findEntry(CandidateEducation, userId, id, client)
    refuse(educationProblem(input, new Date()))
    return toEducation(await education.merge(educationAttributes(input)).save())
  })
}

export async function removeEducation(userId: number, id: number, trx?: TransactionClientContract) {
  return changeProfile(userId, trx, async (client) => {
    const education = await findEntry(CandidateEducation, userId, id, client)
    await education.delete()
  })
}

/**
 * Skill names to suggest: the tags most used by open adverts. Never tags
 * from other people's profiles.
 */
export async function skillSuggestions() {
  const tags = await listedTags(200)
  return tags.map((tag) => tag.name)
}

/**
 * Runs the work in the caller's transaction or a new one. The user's row is
 * locked first: two requests at once cannot both take the last free place or
 * add the same skill, and nothing is added to an account being deleted.
 */
async function changeProfile<T>(
  userId: number,
  trx: TransactionClientContract | undefined,
  work: (trx: TransactionClientContract) => Promise<T>
): Promise<T> {
  const run = async (client: TransactionClientContract) => {
    await User.query({ client }).where('id', userId).forUpdate().firstOrFail()
    const result = await work(client)
    await refreshTalentProfile(userId, client)
    return result
  }
  return trx ? run(trx) : db.transaction(run)
}

type EntryModel = typeof CandidateSkill | typeof CandidateExperience | typeof CandidateEducation

/** An entry of somebody else is not found, like one that never was. */
async function findEntry<T extends EntryModel>(
  model: T,
  userId: number,
  id: number,
  client: TransactionClientContract
): Promise<InstanceType<T>> {
  return model.query({ client }).where('user_id', userId).where('id', id).firstOrFail() as Promise<
    InstanceType<T>
  >
}

function refuse(problem: ProfileProblem | null) {
  if (problem) throw new ProfileRefused(problem)
}

async function checkRoom(
  model: EntryModel,
  userId: number,
  limit: number,
  field: string,
  what: string,
  client: TransactionClientContract
) {
  const row = await client.from(model.table).where('user_id', userId).count('* as total').first()
  if (Number(row.total) >= limit) {
    refuse({ field, message: `A profile holds up to ${limit} ${what}. Remove one first.` })
  }
}

async function checkSkill(
  userId: number,
  input: SkillInput,
  client: TransactionClientContract,
  exceptId = 0
) {
  refuse(skillProblem(input))
  const same = await CandidateSkill.query({ client })
    .where('user_id', userId)
    .whereNot('id', exceptId)
    .whereHas('tag', (q) => q.where('slug', tagSlug(input.name)))
    .first()
  if (same) refuse({ field: 'name', message: `${same.name} is in your skills already.` })
}

function skillAttributes(input: SkillInput) {
  return {
    name: input.name.trim().replace(/\s+/g, ' '),
    level: input.level ?? null,
    years: input.years ?? null,
    source: input.source ?? 'manual',
  }
}

function experienceAttributes(input: ExperienceInput) {
  return {
    title: input.title,
    company: input.company,
    location: input.location || null,
    startMonth: input.startMonth,
    endMonth: input.endMonth || null,
    description: input.description || null,
    source: input.source ?? 'manual',
  }
}

function educationAttributes(input: EducationInput) {
  return {
    school: input.school,
    degree: input.degree || null,
    field: input.field || null,
    startYear: input.startYear ?? null,
    endYear: input.endYear ?? null,
    source: input.source ?? 'manual',
  }
}

function toSkill(row: CandidateSkill): ProfileSkill {
  return {
    id: row.id,
    tagId: row.tagId,
    slug: row.tag.slug,
    name: row.name,
    level: row.level,
    years: row.years,
    source: row.source,
  }
}

function toExperience(row: CandidateExperience): ProfileExperience {
  return {
    id: row.id,
    title: row.title,
    company: row.company,
    location: row.location,
    startMonth: row.startMonth,
    endMonth: row.endMonth,
    description: row.description,
    source: row.source,
  }
}

function toEducation(row: CandidateEducation): ProfileEducation {
  return {
    id: row.id,
    school: row.school,
    degree: row.degree,
    field: row.field,
    startYear: row.startYear,
    endYear: row.endYear,
    source: row.source,
  }
}
