import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Job from '#models/job'
import LlmAssignment from '#models/llm_assignment'
import MeaningSpace from '#models/meaning_space'
import User from '#models/user'
import { MEANING_TERMS } from '#domain/meaning'
import { queueSpace, vectorsJob } from '#services/meaning/builder'
import { chosenModel, isFrom, meaningOffered } from '#services/meaning/spaces'
import { KINDS, hashOf, textsOf, type VectorKind } from '#services/meaning/texts'

/**
 * Keeps the rows of vectors in step with adverts, profiles and consents. A
 * change of a text takes its old vector away in the same transaction, so what
 * somebody deletes from their profile stops counting at once and not when a
 * model finds the time.
 */

/** Doing without a vector for hours is better than asking a broken model all day. */
const PATIENCE_HOURS = 6

type Db = TransactionClientContract | typeof db

/** Rows from before are left alone when the text is the same. */
async function remember(
  kind: VectorKind,
  spaceId: number,
  id: number,
  text: string,
  client: Db
): Promise<boolean> {
  const { table, column } = KINDS[kind]
  const { rows } = await client.rawQuery(
    `INSERT INTO ${table} (space_id, ${column}, text_hash, state, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (space_id, ${column}) DO UPDATE
     SET text_hash = excluded.text_hash, state = excluded.state, embedding = NULL, updated_at = excluded.updated_at
     WHERE ${table}.text_hash IS DISTINCT FROM excluded.text_hash
     RETURNING state`,
    [spaceId, id, hashOf(text), text ? 'waiting' : 'empty', new Date()] as any[]
  )
  return rows[0]?.state === 'waiting'
}

const forget = (kind: VectorKind, id: number, client: Db) =>
  client.from(KINDS[kind].table).where(KINDS[kind].column, id).delete()

const livingSpaces = (client: Db) =>
  client.from('meaning_spaces').whereNot('status', 'retired').select('id', 'status')

async function track(kind: VectorKind, id: number, text: string, client: Db) {
  for (const space of await livingSpaces(client)) {
    const waiting = await remember(kind, space.id, id, text, client)
    // The run that builds a new space finds the row by itself.
    if (!waiting || space.status !== 'active') continue
    await vectorsJob.add(
      { spaceId: space.id, only: { kind, id } },
      {
        client: client === db ? undefined : (client as TransactionClientContract),
        userId: kind === 'profile' ? id : null,
        // Of its own, or two people saving at once would wait for each other.
        key: `vectors:${space.id}:${kind}:${id}`,
      }
    )
  }
}

/** Call it in the transaction that changed, published or closed an advert. */
export async function advertChanged(jobId: number, trx: TransactionClientContract) {
  const spaces = await livingSpaces(trx)
  if (!spaces.length) return
  const texts = await textsOf('advert', [jobId], trx)
  const text = texts.get(jobId)
  if (text === undefined) await forget('advert', jobId, trx)
  else await track('advert', jobId, text, trx)
}

/**
 * Called by refreshTalentProfile, and so after every change to a profile. Does
 * nothing for people who did not agree.
 */
export async function profileChanged(userId: number, trx: TransactionClientContract) {
  const agreed = await trx
    .from('meaning_consents')
    .where({ user_id: userId, terms: MEANING_TERMS })
    .first()
  if (!agreed) return
  const spaces = await livingSpaces(trx)
  if (!spaces.length) return
  const texts = await textsOf('profile', [userId], trx)
  await track('profile', userId, texts.get(userId)!, trx)
}

/** For the candidate's own pages: whether they are asked, and what they said. */
export async function meaningChoice(userId: number) {
  const row = await db
    .from('meaning_consents')
    .where({ user_id: userId, terms: MEANING_TERMS })
    .first()
  return { offered: await meaningOffered(), agreed: row !== null }
}

/** A candidate's yes or no. A no deletes the vector with it. */
export async function setAgreed(userId: number, agreed: boolean) {
  await db.transaction(async (trx) => {
    // As for every change to a profile, and so not during a deletion.
    await User.query({ client: trx }).where('id', userId).forUpdate().firstOrFail()
    if (!agreed) {
      await trx.from('meaning_consents').where('user_id', userId).delete()
      await forget('profile', userId, trx)
      return
    }
    await trx.rawQuery(
      `INSERT INTO meaning_consents (user_id, terms, agreed_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET terms = excluded.terms, agreed_at = excluded.agreed_at
       WHERE meaning_consents.terms <> excluded.terms`,
      [userId, MEANING_TERMS, new Date()] as any[]
    )
    await profileChanged(userId, trx)
  })
}

/** Everything that should have a vector has a row, and nothing else has one. */
export async function reconcile(spaceId: number, client: Db = db) {
  const now = new Date()
  const listed = () =>
    Job.query()
      .withScopes((scopes) => scopes.listed())
      .select('jobs.id')
  const consents = () =>
    db.from('meaning_consents').where('terms', MEANING_TERMS).select('meaning_consents.user_id')

  await client
    .from('job_vectors')
    .where('space_id', spaceId)
    .whereNotIn('job_id', listed())
    .delete()
  await client
    .from('profile_vectors')
    .where('space_id', spaceId)
    .whereNotIn('user_id', consents())
    .delete()

  const jobs = listed().toSQL()
  await client.rawQuery(
    `INSERT INTO job_vectors (space_id, job_id, state, updated_at)
     SELECT ?, listed.id, 'waiting', ? FROM (${jobs.sql}) AS listed
     ON CONFLICT DO NOTHING`,
    [spaceId, now, ...jobs.bindings] as any[]
  )
  // SKIP LOCKED: somebody whose account is being deleted has a consent until it is.
  await client.rawQuery(
    `INSERT INTO profile_vectors (space_id, user_id, state, updated_at)
     SELECT ?, users.id, 'waiting', ? FROM users
     JOIN meaning_consents ON meaning_consents.user_id = users.id AND meaning_consents.terms = ?
     WHERE users.role = 'candidate' FOR KEY SHARE OF users SKIP LOCKED
     ON CONFLICT DO NOTHING`,
    [spaceId, now, MEANING_TERMS] as any[]
  )
}

async function hasWaiting(spaceId: number) {
  const { rows } = await db.rawQuery(
    `SELECT EXISTS (SELECT 1 FROM job_vectors WHERE space_id = :id AND state = 'waiting')
         OR EXISTS (SELECT 1 FROM profile_vectors WHERE space_id = :id AND state = 'waiting') AS waiting`,
    { id: spaceId }
  )
  return rows[0].waiting as boolean
}

/**
 * A round of the scheduler: picks up what no call to the functions above told
 * about (an advert that ran out or is shown again, a job that got lost), and
 * deletes what is not used any more. Returns in how many spaces there is work.
 */
export async function tendVectors(now = new Date()): Promise<number> {
  await MeaningSpace.query().where('status', 'retired').delete()

  // Switched off at the connection is a pause. "None" is the end.
  const assigned = await LlmAssignment.findBy('purpose', 'embedding')
  const chosen = await chosenModel()
  if (!assigned && !chosen) {
    await MeaningSpace.query().delete()
    return 0
  }

  let queued = 0
  for (const space of await MeaningSpace.all()) {
    // Begun, and then the admin chose another model after all.
    if (space.status === 'building' && chosen && !isFrom(space, chosen)) {
      await space.delete()
      continue
    }
    await reconcile(space.id)
    const failed = space.problemAt?.toMillis() ?? 0
    if (now.getTime() - failed < PATIENCE_HOURS * 3_600_000) continue
    const due = space.status === 'building' || (await hasWaiting(space.id))
    if (due && (await queueSpace(space.id))) queued++
  }
  return queued
}
