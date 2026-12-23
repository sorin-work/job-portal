import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import logger from '@adonisjs/core/services/logger'
import MeaningSpace from '#models/meaning_space'
import { MEANING_TERMS, type VectorCounts } from '#domain/meaning'
import { SAMPLE_TEXTS, scalesFrom } from '#domain/meaning_samples'
import { defineJob, underway } from '#services/background/queue'
import { EMBEDDING_BATCH, embedTexts } from '#services/llm/embeddings'
import { LlmFailed } from '#services/llm/errors'
import type { LlmTarget } from '#services/llm/types'
import { modelOf, vectorExtension } from '#services/meaning/spaces'
import { KINDS, hashOf, textsOf, type VectorKind } from '#services/meaning/texts'

/**
 * Computes the vectors that wait for it: those of a whole space, or the one of
 * an advert or a profile that changed. Every batch is stored on its own, so a
 * run that is cut off goes on where it was and pays for nothing twice.
 */
type Work = {
  spaceId: number
  only?: { kind: VectorKind; id: number }
  /** Goes back and forth between the jobs of one run, see `queueSpace`. */
  turn?: 0 | 1
}

export const vectorsJob = defineJob<Work>('vectors', {
  purpose: 'embedding',
  retryAfter: [1, 5, 30],
  run: (work) => build(work),
})

/**
 * After this long a run ends and queues the next one. In between, whatever else
 * waits for the same model gets its turn; a model at home does one thing at a
 * time, and the first run can take hours there.
 */
const TURN_MS = 30_000

const turnKey = (spaceId: number, turn: 0 | 1) => `vectors:${spaceId}:${turn}`

const queueTurn = (spaceId: number, turn: 0 | 1, client?: TransactionClientContract) =>
  vectorsJob.add({ spaceId, turn }, { client, key: turnKey(spaceId, turn), priority: 'low' })

/** Works on everything that waits in a space. False when that is under way. */
export async function queueSpace(spaceId: number, client?: TransactionClientContract) {
  // A running job holds its key, so the next turn needs another one.
  if (await underway(turnKey(spaceId, 1))) return false
  return queueTurn(spaceId, 0, client)
}

type Only = Work['only']
type Row = { id: number; hash: string | null }

async function build({ spaceId, only, turn = 0 }: Work) {
  // Nothing could compare them, so nothing is sent.
  if ((await vectorExtension()) !== 'ready') return 'no_extension'
  const end = Date.now() + TURN_MS
  for (;;) {
    // Read again before every batch: an admin may have stopped it.
    const space = await MeaningSpace.find(spaceId)
    if (!space || space.status === 'retired') return 'gone'
    const target = await modelOf(space)
    if (!target) return 'no_model'
    try {
      if (space.dimensions === null) {
        await measure(space, target)
        continue
      }
      const batch = await nextBatch(space.id, only)
      if (batch) {
        if (!only && Date.now() > end) {
          await queueTurn(spaceId, turn === 0 ? 1 : 0)
          return 'next_turn'
        }
        await embedBatch(space, target, batch.kind, batch.rows)
        continue
      }
      if (space.problem && !only) await space.merge({ problem: null, problemAt: null }).save()
      if (only || space.status !== 'building') return 'done'
      if (await activate(space)) return 'activated'
    } catch (error) {
      if (!(error instanceof LlmFailed)) throw error
      await noteProblem(space, error)
      if (error.retryable) throw error
      return 'failed'
    }
  }
}

/** The new model reads the samples, which are invented, and gets its scale. */
async function measure(space: MeaningSpace, target: LlmTarget) {
  const answers = await embedPatiently(target, SAMPLE_TEXTS)
  const vectors = answers.filter((vector) => vector !== null)
  if (vectors.length < answers.length) {
    throw new LlmFailed('rejected', { detail: 'The model refused our short sample texts.' })
  }
  const scales = scalesFrom(vectors)
  if (!scales) {
    throw new LlmFailed('setup', {
      detail:
        'This model does not tell texts that belong together from texts that do not. Choose another one.',
    })
  }
  await space
    .merge({
      dimensions: vectors[0].length,
      profileFloor: scales.profile.floor,
      profileGood: scales.profile.good,
      searchFloor: scales.search.floor,
      searchGood: scales.search.good,
      problem: null,
      problemAt: null,
    })
    .save()
}

async function nextBatch(spaceId: number, only: Only) {
  for (const kind of only ? [only.kind] : (Object.keys(KINDS) as VectorKind[])) {
    const { table, column } = KINDS[kind]
    const found = await db
      .from(table)
      .where({ space_id: spaceId, state: 'waiting' })
      .if(only, (query) => query.where(column, only!.id))
      .orderBy(column)
      .limit(EMBEDDING_BATCH)
      .select(`${column} as id`, 'text_hash as hash')
    if (found.length) return { kind, rows: found as Row[] }
  }
  return null
}

async function embedBatch(space: MeaningSpace, target: LlmTarget, kind: VectorKind, rows: Row[]) {
  const { table, column } = KINDS[kind]
  /** The row, as long as it is about the text we have seen. */
  const mine = (id: number, hash: string | null) => {
    const query = db.from(table).where({ space_id: space.id, [column]: id, state: 'waiting' })
    return hash === null ? query.whereNull('text_hash') : query.where('text_hash', hash)
  }

  const ids = await allowed(
    kind,
    rows.map((row) => row.id)
  )
  const texts = await textsOf(kind, ids)
  const items: Array<{ id: number; hash: string; text: string }> = []
  for (const row of rows) {
    const text = texts.get(row.id)
    if (text === undefined) {
      await mine(row.id, row.hash).delete()
      continue
    }
    const hash = hashOf(text)
    const state = text ? 'waiting' : 'empty'
    if (hash !== row.hash || !text) {
      const changed = await mine(row.id, row.hash).update({ text_hash: hash, state }, ['space_id'])
      // Somebody saved in between; the next round reads it again.
      if (!changed.length) continue
    }
    if (text) items.push({ id: row.id, hash, text })
  }
  if (!items.length) return

  const vectors = await embedPatiently(
    target,
    items.map((item) => item.text)
  )
  // One text can be a problem. All of them at once are a problem of the model.
  if (items.length > 1 && vectors.every((vector) => vector === null)) {
    throw new LlmFailed('rejected', { detail: `The model refused ${items.length} texts in a row.` })
  }
  for (const [index, { id, hash }] of items.entries()) {
    const vector = vectors[index]
    if (vector && vector.length !== space.dimensions) {
      throw new LlmFailed('setup', {
        detail: `The model answers with ${vector.length} numbers now, and with ${space.dimensions} before.`,
      })
    }
    // Nothing happens to a row that is gone or about another text by now: the
    // answer is thrown away with the account, the consent or the old text.
    await mine(id, hash).update({
      state: vector ? 'ready' : 'refused',
      embedding: vector,
      updated_at: new Date(),
    })
  }
}

/** Asked again right before the text goes out, whatever the rows say. */
async function allowed(kind: VectorKind, ids: number[]): Promise<number[]> {
  if (kind === 'advert') return ids
  const rows = await db
    .from('meaning_consents')
    .join('users', 'users.id', 'meaning_consents.user_id')
    .where('meaning_consents.terms', MEANING_TERMS)
    .whereIn('users.id', ids)
    .select('users.id')
  return rows.map((row) => row.id as number)
}

/** Shorter than this, a text that is refused is not refused for its length. */
const SHORTEST = 500

/**
 * When a server refuses a request, one text in it may be too long for the
 * model, or it takes fewer texts at a time. So the batch is halved until it
 * fits, and a single text as well. Null for a text that is refused in any
 * length.
 */
async function embedPatiently(target: LlmTarget, texts: string[]): Promise<Array<number[] | null>> {
  try {
    return await embedTexts(target, texts)
  } catch (error) {
    const tooMuch =
      error instanceof LlmFailed && ['rejected', 'refused', 'token_limit'].includes(error.reason)
    if (!tooMuch) throw error
    if (texts.length > 1) {
      const half = Math.ceil(texts.length / 2)
      return [
        ...(await embedPatiently(target, texts.slice(0, half))),
        ...(await embedPatiently(target, texts.slice(half))),
      ]
    }
    const [text] = texts
    if (text.length <= SHORTEST) return [null]
    return embedPatiently(target, [text.slice(0, Math.ceil(text.length / 2))])
  }
}

/**
 * The new space takes over from the old one in one step. False when something
 * has come in since the last look.
 */
async function activate(space: MeaningSpace): Promise<boolean> {
  const counts = await countVectors(space.id)
  if (counts.waiting) return false
  if (counts.refused && !counts.ready) {
    throw new LlmFailed('rejected', { detail: 'The model refused every text.' })
  }
  const activated = await db.transaction(async (trx) => {
    // First the row itself: an admin may have stopped it in this moment.
    const mine = await trx
      .from('meaning_spaces')
      .where({ id: space.id, status: 'building' })
      .forUpdate()
      .first()
    if (!mine) return false
    // Not deleted yet, for the requests that are reading it.
    await trx
      .from('meaning_spaces')
      .where('status', 'active')
      .update({ status: 'retired', updated_at: new Date() })
    await trx
      .from('meaning_spaces')
      .where('id', space.id)
      .update({ status: 'active', activated_at: new Date(), updated_at: new Date() })
    return true
  })
  if (!activated) return false
  logger.info({ space: space.id, model: space.model, ...counts }, 'vectors: a new model is in use')
  return true
}

export async function countVectors(spaceId: number): Promise<VectorCounts> {
  const counts: VectorCounts = { adverts: 0, profiles: 0, waiting: 0, ready: 0, refused: 0 }
  for (const kind of Object.keys(KINDS) as VectorKind[]) {
    const rows = await db
      .from(KINDS[kind].table)
      .where('space_id', spaceId)
      .groupBy('state')
      .select('state')
      .count('* as total')
    for (const row of rows) {
      const total = Number(row.total)
      counts[kind === 'advert' ? 'adverts' : 'profiles'] += total
      if (row.state in counts) counts[row.state as 'waiting' | 'ready' | 'refused'] += total
    }
  }
  return counts
}

/** For the admin. What a server says can repeat a text, so only its number is kept. */
async function noteProblem(space: MeaningSpace, error: LlmFailed) {
  const { httpStatus, detail, message } = error
  // Without a scale only invented texts were sent, and our own words have no number.
  const said = space.dimensions === null || httpStatus === null ? detail : null
  const problem = said ?? (httpStatus === null ? message : `${message} (HTTP ${httpStatus})`)
  await MeaningSpace.query()
    .where('id', space.id)
    .update({ problem: problem.slice(0, 500), problem_at: DateTime.now().toJSDate() })
}
