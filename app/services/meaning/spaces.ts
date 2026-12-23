import db from '@adonisjs/lucid/services/db'
import LlmConnection from '#models/llm_connection'
import MeaningSpace from '#models/meaning_space'
import type { ExtensionState } from '#domain/meaning'
import { TEXT_VERSION } from '#domain/meaning_text'
import { connectionFor, toTarget } from '#services/llm/connections'
import type { LlmTarget } from '#services/llm/types'

/**
 * Which model the vectors are from, and whether they can be used. A space is
 * all vectors of one model. An admin chooses a model on /admin/llm; that sends
 * nothing yet. When they start it, a second space is built next to the one in
 * use and takes its place in the moment it is complete.
 */

/** An image can be swapped under a running app, but not every second. */
const EXTENSION_CHECK_MS = 60_000
let seenReady = 0

export async function vectorExtension(): Promise<ExtensionState> {
  if (Date.now() - seenReady < EXTENSION_CHECK_MS) return 'ready'
  // Both: after going back to an image without it the database still lists it.
  const { rows } = await db.rawQuery(
    `SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') AS available,
            EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS created`
  )
  const [{ available, created }] = rows
  if (!available) return 'missing'
  if (!created) return 'not_created'
  seenReady = Date.now()
  return 'ready'
}

/** Switches pgvector on in this database. False when our role may not. */
export async function createVectorExtension(): Promise<boolean> {
  try {
    // A savepoint of its own, so that a no does not break a transaction around it.
    await db.transaction((trx) => trx.rawQuery('CREATE EXTENSION IF NOT EXISTS vector'))
    return true
  } catch (error) {
    // insufficient_privilege
    if ((error as { code?: string }).code === '42501') return false
    throw error
  }
}

type Fingerprint = Pick<MeaningSpace, 'kind' | 'baseUrl' | 'model' | 'textVersion'>

/** Whether the vectors of a space are what this model would answer now. */
export function isFrom(space: Fingerprint, target: LlmTarget) {
  return (
    space.kind === target.kind &&
    space.baseUrl === target.baseUrl &&
    space.model === target.model &&
    space.textVersion === TEXT_VERSION
  )
}

/** The model an admin chose for this. The app's own; never one of a company. */
export function chosenModel() {
  return connectionFor('embedding')
}

/**
 * The connection to the model of a space, or null when it cannot be asked any
 * more: removed, switched off, or changed into another model. While a new
 * model takes over that is not the one that is chosen now.
 */
export async function modelOf(space: MeaningSpace): Promise<LlmTarget | null> {
  const chosen = await chosenModel()
  if (!chosen) return null
  if (isFrom(space, chosen)) return chosen
  // Nobody wants to change to it any more.
  if (space.status === 'building') return null
  const connection = space.connectionId ? await LlmConnection.find(space.connectionId) : null
  if (!connection?.enabled) return null
  const target = toTarget(connection)
  return isFrom(space, target) ? target : null
}

/**
 * The vectors to compare with, or null when nothing is matched by meaning:
 * no model is chosen, it is switched off, nothing is computed yet, or the
 * database cannot do it. Everything that reads vectors starts here.
 */
export async function spaceInUse(): Promise<MeaningSpace | null> {
  const space = await MeaningSpace.findBy('status', 'active')
  if (!space || !(await chosenModel())) return null
  return (await vectorExtension()) === 'ready' ? space : null
}

/**
 * Whether candidates are asked if they want this. Also while the first vectors
 * are computed.
 */
export async function meaningOffered(): Promise<boolean> {
  const space = await MeaningSpace.query().whereNot('status', 'retired').first()
  if (!space || !(await chosenModel())) return false
  return (await vectorExtension()) === 'ready'
}
