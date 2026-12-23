import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import MeaningSpace from '#models/meaning_space'
import {
  MEANING_TERMS,
  estimateTokens,
  type SpaceView,
  type VectorsOverview,
} from '#domain/meaning'
import { SAMPLE_TEXTS } from '#domain/meaning_samples'
import { MEANING_TEXT_MAX, TEXT_VERSION } from '#domain/meaning_text'
import { callCost } from '#domain/llm_usage'
import { dropLowPriority } from '#services/background/queue'
import { countVectors, queueSpace } from '#services/meaning/builder'
import {
  chosenModel,
  createVectorExtension,
  isFrom,
  modelOf,
  vectorExtension,
} from '#services/meaning/spaces'
import { reconcile } from '#services/meaning/tracking'
import type { LlmTarget } from '#services/llm/types'

/** What the admin sees and does about the vectors, on the page of the models. */

async function view(space: MeaningSpace): Promise<SpaceView> {
  return {
    model: space.model,
    connectionName: space.connectionName,
    dimensions: space.dimensions,
    counts: await countVectors(space.id),
    problem: space.problem,
    reachable: (await modelOf(space)) !== null,
  }
}

export async function vectorsOverview(): Promise<VectorsOverview> {
  const chosen = await chosenModel()
  const spaces = await MeaningSpace.query().whereNot('status', 'retired')
  const active = spaces.find((space) => space.status === 'active') ?? null
  const building = spaces.find((space) => space.status === 'building') ?? null
  const isNew = chosen !== null && !spaces.some((space) => isFrom(space, chosen))
  return {
    extension: await vectorExtension(),
    chosen: chosen && { name: chosen.name, model: chosen.model },
    active: active && (await view(active)),
    building: building && (await view(building)),
    estimate: isNew ? await estimate(chosen) : null,
  }
}

/**
 * How much a first run sends, rather too much than too little. Counted by the
 * database: making the texts of thousands of people would take too long for a page.
 */
async function estimate(target: LlmTarget) {
  const adverts = await db
    .from(
      Job.query()
        .withScopes((scopes) => scopes.listed())
        .select(
          db.raw(
            'least(length(title) + length(tags_text) + length(description), ?) as characters',
            [MEANING_TEXT_MAX]
          )
        )
        .as('adverts')
    )
    .count('* as total')
    .sum('characters as characters')
    .first()
  const { rows } = await db.rawQuery(
    `SELECT count(*) AS total, sum(least(characters, :most)) AS characters FROM (
       SELECT coalesce(length(headline), 0)
         + coalesce((SELECT sum(length(name) + 2) FROM candidate_skills WHERE user_id = consent.user_id), 0)
         + coalesce((SELECT sum(length(title) + coalesce(length(description), 0) + 3)
                     FROM candidate_experiences WHERE user_id = consent.user_id), 0) AS characters
       FROM meaning_consents AS consent
       LEFT JOIN candidate_profiles ON candidate_profiles.user_id = consent.user_id
       WHERE consent.terms = :terms
     ) AS profiles`,
    { most: MEANING_TEXT_MAX, terms: MEANING_TERMS }
  )
  const samples = SAMPLE_TEXTS.join('').length
  const characters = samples + Number(adverts.characters ?? 0) + Number(rows[0].characters ?? 0)
  const tokens = estimateTokens(characters)
  return {
    adverts: Number(adverts.total),
    profiles: Number(rows[0].total),
    tokens,
    cost: callCost({ inputTokens: tokens, outputTokens: 0 }, target),
  }
}

export class VectorsRefused extends Error {}

/**
 * Begins to compute the vectors of the chosen model, or goes on with them after
 * a problem. What is in use stays in use until all of them are there. Two clicks
 * are one run: there is one space that is built, and one job for it.
 */
export async function startVectors(): Promise<LlmTarget> {
  const target = await chosenModel()
  if (!target) throw new VectorsRefused('Choose a model for "Matching by meaning" first.')
  const extension = await vectorExtension()
  if (extension === 'missing') {
    throw new VectorsRefused('The database has no pgvector. See docs/semantic-matching.md.')
  }
  if (extension === 'not_created' && !(await createVectorExtension())) {
    throw new VectorsRefused(
      'The account of this app may not switch pgvector on. Have a superuser of the database run: CREATE EXTENSION vector'
    )
  }

  await db.transaction(async (trx) => {
    const spaces = await MeaningSpace.query({ client: trx }).whereNot('status', 'retired')
    let space = spaces.find((other) => isFrom(other, target))
    // Not wanted any more, when it is of a third model.
    await MeaningSpace.query({ client: trx })
      .where('status', 'building')
      .whereNot('id', space?.id ?? 0)
      .delete()
    if (!space) {
      const { rows } = await trx.rawQuery(
        `INSERT INTO meaning_spaces
           (status, connection_id, connection_name, kind, base_url, model, text_version, created_at)
         VALUES ('building', ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (status) WHERE status <> 'retired' DO NOTHING RETURNING id`,
        [
          typeof target.id === 'number' ? target.id : null,
          target.name,
          target.kind,
          target.baseUrl,
          target.model,
          TEXT_VERSION,
          new Date(),
        ] as any[]
      )
      // Another admin, or the first of two clicks, was quicker.
      if (!rows.length) return
      space = await MeaningSpace.findOrFail(rows[0].id, { client: trx })
    }
    await space.merge({ problem: null, problemAt: null }).save()
    // A text that was refused gets another chance.
    for (const table of ['job_vectors', 'profile_vectors']) {
      await trx
        .from(table)
        .where({ space_id: space.id, state: 'refused' })
        .update({ state: 'waiting', updated_at: new Date() })
    }
    await reconcile(space.id, trx)
    // One that waits for its next try would keep a new one out.
    await dropLowPriority('vectors', { spaceId: space.id })
    await queueSpace(space.id, trx)
  })
  return target
}

/** Gives up a run that has not finished. What is in use stays. */
export async function stopVectors() {
  const [deleted] = await MeaningSpace.query().where('status', 'building').delete()
  return Number(deleted) > 0
}

/** All vectors of all models. Nothing is matched by meaning then. */
export async function deleteVectors() {
  const [deleted] = await MeaningSpace.query().delete()
  return Number(deleted) > 0
}
