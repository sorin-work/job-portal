import { createHash } from 'node:crypto'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Job from '#models/job'
import TalentProfile from '#models/talent_profile'
import { advertText, profileText } from '#domain/meaning_text'
import { loadTalentSources } from '#services/talent_service'

/**
 * The two kinds of things that have a vector: open adverts, and profiles of
 * candidates who agreed. The names of their tables and columns are from here
 * only, since they go into SQL as they are.
 */
export const KINDS = {
  advert: { table: 'job_vectors', column: 'job_id' },
  profile: { table: 'profile_vectors', column: 'user_id' },
} as const
export type VectorKind = keyof typeof KINDS

/** Decides whether a text has changed. */
export function hashOf(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

/** The texts as they are now. Adverts that are not open are not in the answer. */
async function advertTexts(ids: number[], trx?: TransactionClientContract) {
  const jobs = await Job.query({ client: trx })
    .withScopes((scopes) => scopes.listed())
    .whereIn('jobs.id', ids)
    .preload('tags')
  return new Map(
    jobs.map((job) => [
      job.id,
      advertText({
        title: job.title,
        description: job.description,
        skills: job.tags.map((tag) => tag.name).sort(),
      }),
    ])
  )
}

/** The same for candidates. Whether they agreed is for the caller to know. */
async function profileTexts(ids: number[], trx?: TransactionClientContract) {
  // Not their settings for the talent pool: everybody gets the strictest ones.
  const rows = ids.map((userId) =>
    new TalentProfile().merge({ userId, showEmployers: false, showInterviews: false })
  )
  const sources = rows.length ? await loadTalentSources(rows, trx) : []
  return new Map(sources.map((source, index) => [ids[index], profileText(source)]))
}

export function textsOf(kind: VectorKind, ids: number[], trx?: TransactionClientContract) {
  return kind === 'advert' ? advertTexts(ids, trx) : profileTexts(ids, trx)
}
