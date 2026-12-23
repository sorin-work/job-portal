import { DateTime } from 'luxon'
import { errors as vineErrors } from '@vinejs/vine'
import { errors as lucidErrors } from '@adonisjs/lucid'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import User from '#models/user'
import CandidateProfile from '#models/candidate_profile'
import CvImport from '#models/cv_import'
import { readAnswer } from '#domain/cv_answer'
import { BASIC_FIELDS, isEmpty, reviewSuggestions, type CvSuggestions } from '#domain/cv_import'
import { untrusted } from '#domain/llm'
import { PROFILE_LIMITS, type ImportSource, type SkillLevel } from '#domain/profile'
import { defineJob, underway } from '#services/background/queue'
import { CvUnreadable, readCvText } from '#services/cv_text'
import { LlmError, LlmUnavailable, completeJson, llmAvailable } from '#services/llm/index'
import { confirmedElsewhere, saveLinks } from '#services/profile_links'
import {
  ProfileRefused,
  addEducation,
  addExperience,
  addSkill,
  loadStructuredProfile,
  updateEducation,
  updateExperience,
  updateSkill,
} from '#services/profile_service'
import { refreshTalentProfile } from '#services/talent_service'
import { educationValidator, experienceValidator, skillValidator } from '#validators/profile'
import { cvAnswerValidator, type CvImportChoice } from '#validators/cv_import'

/**
 * Fills in a profile from the CV: a click queues it, a worker reads while the
 * page asks how far it is, and what it finds waits in `cv_imports` until the
 * candidate has chosen. Nothing here writes to the profile before that.
 *
 * Suggestions from GitHub and LinkedIn wait in the same table, one row for each
 * source, and are saved by the same function. Where they come from is in
 * github_import_service.ts and linkedin_import_service.ts.
 */

/** How long suggestions wait for a decision. */
const KEEP_DAYS = 7
/** Old enough to ask whether its job is still there. */
const LOST_SECONDS = 60

const INTERRUPTED: Record<ImportSource, string> = {
  cv: 'Reading your CV was interrupted. Please start it again.',
  github: 'Reading from GitHub was interrupted. Please connect again.',
  // Read at once, so there is nothing to interrupt.
  linkedin: 'Reading the file was interrupted. Please upload it again.',
}
const UNEXPECTED = 'Something went wrong while reading your CV. Please try again.'
const NOTHING_FOUND = 'The AI model found nothing in your CV that fits a profile.'

const INSTRUCTIONS = `You read the CV of a candidate and return what it says as JSON, for a form that the candidate checks afterwards.

Rules:
- Copy, do not invent. Leave out what the CV does not say: null for a single value, [] for a list.
- Keep the language and the spelling of the CV. Write names of skills, companies and schools exactly as they stand there.
- Leave out age, date of birth, nationality, gender, marital status, religion, children and photos, even when the CV has them.
- Dates as "2021-03", or "2021" when the CV has no month. "present" as the end of a job that goes on.
- Skills are single tools, languages or methods ("PostgreSQL"), at most 50. Level and years only when the CV states them.
- Jobs with the newest first, at most 30, each description in at most three sentences.

{
  "headline": "current job title or profession, up to 120 characters",
  "location": "town and country the candidate lives in",
  "summary": "the introduction of the CV, up to 600 characters",
  "skills": [{"name": "", "level": "1 beginner, 2 intermediate, 3 advanced, 4 expert, or null", "years": 0}],
  "experience": [{"title": "", "company": "", "location": "", "start": "", "end": "", "description": ""}],
  "education": [{"school": "", "degree": "", "field": "", "start": "", "end": ""}]
}`

/** 50 skills and 30 jobs, with some room. */
const MAX_TOKENS = 6000

export class NoCv extends Error {
  constructor() {
    super('Upload your CV first.')
  }
}

/** Where an import stands, for the pages. Null when there is none. */
export async function currentCvImport(
  userId: number,
  source: ImportSource = 'cv'
): Promise<CvImport | null> {
  const row = await CvImport.query().where({ user_id: userId, source }).first()
  if (!row || row.updatedAt < DateTime.now().minus({ days: KEEP_DAYS })) return null
  if (await isLost(row))
    row.merge({ status: 'failed', error: INTERRUPTED[row.source], retryable: true })
  return row
}

/** The suggestions next to what the profile has now, for the page that asks. */
export async function reviewImport(row: CvImport | null) {
  if (row?.status !== 'ready' || !row.suggestions) return null
  const profile = await CandidateProfile.find(row.userId)
  const review = reviewSuggestions(row.suggestions, {
    headline: profile?.headline ?? null,
    location: profile?.location ?? null,
    summary: profile?.summary ?? null,
    ...(await loadStructuredProfile(row.userId)),
  })
  const suggested = row.suggestions.links ?? []
  const elsewhere = await confirmedElsewhere(row.userId, suggested)
  return {
    ...review,
    links: review.links.map((link) => {
      const { githubId } = suggested[linkIndex(link.key)]
      return { ...link, elsewhere: githubId !== null && elsewhere.has(githubId) }
    }),
  }
}

const linkIndex = (key: string) => Number(key.slice('link'.length))

export const jobKey = (source: ImportSource, importId: number) => `${source}_import:${importId}`

/** Nobody works on it and nobody will: its worker died more than once. */
async function isLost(row: CvImport) {
  if (!row.isRunning) return false
  if (row.updatedAt > DateTime.now().minus({ seconds: LOST_SECONDS })) return false
  return (await underway(jobKey(row.source, row.id))) === null
}

/** Whether the reading has not begun, because others are being read first. */
export async function isInLine(row: CvImport) {
  return row.isRunning && (await underway(jobKey(row.source, row.id))) === 'waiting'
}

/**
 * Has the CV on the profile read and comes back at once. While one is being
 * read, another click changes nothing and costs nothing.
 */
export async function startCvImport(userId: number) {
  if (!(await llmAvailable('cv_import'))) throw new LlmUnavailable()

  await beginImport(userId, 'cv', async (importId, trx) => {
    const profile = await CandidateProfile.find(userId, { client: trx })
    if (!profile?.cvPath) throw new NoCv()
    await cvImportJob.add({ importId }, { client: trx, userId, key: jobKey('cv', importId) })
  })
}

/**
 * Replaces what waits from the same source by a new reading, for which `queue`
 * adds the job. Nothing happens while one is under way.
 */
export async function beginImport(
  userId: number,
  source: ImportSource,
  queue: (importId: number, trx: TransactionClientContract) => Promise<unknown>
) {
  await db.transaction(async (trx) => {
    // Two clicks at once wait for each other here.
    await lockUser(userId, trx)
    const before = await CvImport.query({ client: trx }).where({ user_id: userId, source }).first()
    if (before?.isRunning && !(await isLost(before))) return
    await before?.delete()
    const row = await CvImport.create({ userId, source, status: 'reading' }, { client: trx })
    await queue(row.id, trx)
  })
}

/** Suggestions that needed no job, in the place of those from before. */
export async function storeSuggestions(
  userId: number,
  source: ImportSource,
  suggestions: CvSuggestions
) {
  await db.transaction(async (trx) => {
    await lockUser(userId, trx)
    await CvImport.query({ client: trx }).where({ user_id: userId, source }).delete()
    await CvImport.create({ userId, source, status: 'ready', suggestions }, { client: trx })
  })
}

/** Forgets the suggestions, and an answer that is still to come. */
export async function discardCvImport(userId: number, source: ImportSource = 'cv') {
  await CvImport.query().where({ user_id: userId, source }).delete()
}

/** For the scheduler. */
export async function deleteOldCvImports() {
  await CvImport.query()
    .where('updated_at', '<', DateTime.now().minus({ days: KEEP_DAYS }).toSQL())
    .delete()
}

/**
 * What goes wrong while reading is for the candidate to see and to decide
 * about, so it is written on the import and not tried again. The one more try
 * is for a worker that died, or a database that was away.
 */
export const cvImportJob = defineJob<{ importId: number }>('cv_import', {
  purpose: 'cv_import',
  retryAfter: [1],
  run: ({ importId }) => readFor(importId),
})

async function readFor(id: number) {
  const row = await CvImport.find(id)
  // Gone with the CV or the account, or thrown away by the candidate.
  const profile = row?.isRunning ? await CandidateProfile.find(row.userId) : null
  if (!profile?.cvPath) return
  try {
    const { text, cut } = await readCvText(profile.cvPath)
    // Gone when the CV or the account was deleted in the meantime. Then its
    // text goes nowhere.
    if (!(await changeImport(id, { status: 'asking', cut }))) return
    const suggestions = await ask(text)
    await changeImport(
      id,
      isEmpty(suggestions)
        ? { status: 'failed', error: NOTHING_FOUND, retryable: true }
        : { status: 'ready', suggestions: JSON.stringify(suggestions) }
    )
  } catch (error) {
    const known = error instanceof CvUnreadable || error instanceof LlmError
    if (!known) logger.error({ err: error }, 'cv import failed')
    await changeImport(id, {
      status: 'failed',
      error: known ? error.message : UNEXPECTED,
      retryable: error instanceof LlmError ? error.retryable : !known,
    })
  }
}

async function ask(text: string): Promise<CvSuggestions> {
  const { data } = await completeJson({
    purpose: 'cv_import',
    system: INSTRUCTIONS,
    messages: [{ role: 'user', content: untrusted('CV', text) }],
    validator: cvAnswerValidator,
    maxTokens: MAX_TOKENS,
  })
  return readAnswer(data, text, new Date())
}

/** False when the row is gone, or belongs to a run that was given up. */
export async function changeImport(id: number, columns: Record<string, unknown>) {
  const rows = await db
    .from('cv_imports')
    .where('id', id)
    .whereIn('status', ['reading', 'asking'])
    .update({ ...columns, updated_at: DateTime.now().toJSDate() }, ['id'])
  return rows.length > 0
}

async function lockUser(userId: number, trx: TransactionClientContract) {
  await User.query({ client: trx }).where('id', userId).forUpdate().firstOrFail()
}

/** What is wrong, by the key of the entry and its field: `job2.startMonth`. */
export class ChoiceRefused extends Error {
  constructor(readonly errors: Record<string, string>) {
    super('Some entries need a look.')
  }
}

/**
 * Puts what the candidate ticked and edited on the profile, all of it or
 * nothing, and forgets the suggestions. False when they are gone already,
 * such as after a double click. Throws ChoiceRefused.
 */
export async function saveCvImport(userId: number, choice: CvImportChoice): Promise<boolean> {
  return db.transaction(async (trx) => {
    await lockUser(userId, trx)
    const row = await CvImport.query({ client: trx })
      .where({ id: choice.id, user_id: userId, status: 'ready' })
      .first()
    if (!row) return false
    const { source } = row

    const errors: Record<string, string> = {}
    const attempt = async (key: string, work: () => Promise<unknown>) => {
      try {
        await work()
      } catch (error) {
        Object.assign(errors, problemsOf(key, error))
      }
    }
    // Changes before additions, so that a renamed entry makes room for a new one.
    const changesFirst = <Entry extends { replaces?: number }>(entries: Entry[]) => [
      ...entries.filter((entry) => entry.replaces),
      ...entries.filter((entry) => !entry.replaces),
    ]

    for (const { key, replaces, values } of changesFirst(choice.skills)) {
      await attempt(key, async () => {
        const { level, ...data } = await skillValidator.validate(values)
        const skill = { ...data, level: level as SkillLevel | undefined, source }
        await (replaces ? updateSkill(userId, replaces, skill, trx) : addSkill(userId, skill, trx))
      })
    }
    for (const { key, replaces, values } of changesFirst(choice.experiences)) {
      await attempt(key, async () => {
        const job = { ...(await experienceValidator.validate(values)), source }
        await (replaces
          ? updateExperience(userId, replaces, job, trx)
          : addExperience(userId, job, trx))
      })
    }
    for (const { key, replaces, values } of changesFirst(choice.educations)) {
      await attempt(key, async () => {
        const study = { ...(await educationValidator.validate(values)), source }
        await (replaces
          ? updateEducation(userId, replaces, study, trx)
          : addEducation(userId, study, trx))
      })
    }
    // Only which ones comes from the page. What they say is what was found.
    const links = (row.suggestions?.links ?? []).filter((_, index) =>
      choice.links?.some((key) => linkIndex(key) === index)
    )
    if (!(await saveLinks(userId, links, trx))) {
      errors.links = `A profile holds up to ${PROFILE_LIMITS.links} links. Remove one first.`
    }
    // Undoes everything above.
    if (Object.keys(errors).length) throw new ChoiceRefused(errors)

    await saveBasics(userId, choice.basics, trx)
    await row.delete()
    return true
  })
}

/**
 * The only place where the import writes headline, location and summary.
 * What the candidate did not tick is not in `basics` and stays as it is.
 */
async function saveBasics(
  userId: number,
  basics: CvImportChoice['basics'],
  trx: TransactionClientContract
) {
  const fields = BASIC_FIELDS.filter((field) => basics[field])
  if (!fields.length) return
  const profile =
    (await CandidateProfile.find(userId, { client: trx })) ??
    new CandidateProfile().merge({ userId }).useTransaction(trx)
  for (const field of fields) profile[field] = basics[field]!
  await profile.save()
  await refreshTalentProfile(userId, trx)
}

function problemsOf(key: string, error: unknown): Record<string, string> {
  if (error instanceof ProfileRefused) return { [`${key}.${error.field}`]: error.message }
  if (error instanceof vineErrors.E_VALIDATION_ERROR) {
    const messages = error.messages as Array<{ field: string; message: string }>
    return Object.fromEntries(messages.map(({ field, message }) => [`${key}.${field}`, message]))
  }
  if (error instanceof lucidErrors.E_ROW_NOT_FOUND) {
    return { [key]: 'This is no longer on your profile. Untick it, or load the page again.' }
  }
  throw error
}
