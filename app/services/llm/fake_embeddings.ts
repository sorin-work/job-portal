import { words } from '#domain/words'

/**
 * Stands in for an embedding model: always the same numbers for the same text,
 * with no model and no network. Words of one line of work point in the same
 * direction, so "built payment systems" is near "fintech backend" although
 * they share no word; every other word adds a little of its own. Good enough to
 * try the feature and to test the code around it, and nothing more.
 */
const FIELDS = [
  'pay payment payments fintech bank banks billing invoice invoices ledger checkout card cards transaction transactions transfer refund refunds money',
  'backend api apis server service services database postgresql sql java go node kafka queue queues',
  'frontend web ui interface interfaces react vue css html javascript browser screen screens component components accessible accessibility',
  'data etl pipeline pipelines airflow spark dbt bigquery analytics analysts reporting forecasting python',
  'devops reliability kubernetes terraform docker ansible aws cloud linux infrastructure clusters monitoring deployments operations',
  'nurse hospital ward patient patients care medication wound wounds infusions clinic surgical intensive',
  'warehouse logistics parcel parcels forklift forklifts lorries depot stock delivery deliveries van vans driver driving picking shift storekeeper',
  'accountant accounts bookkeeping bookkeeper tax vat balance auditors controller ifrs datev annual books',
  'marketing campaign campaigns seo advertising brand copywriting newsletter social press slogans content',
  'designer design figma wireframes prototype ux',
  'android ios kotlin swift mobile app',
  'legal lawyer gdpr contracts counsel privacy',
].map((line) => new Set(line.split(' ')))

export const FAKE_DIMENSIONS = 64

/** A small, even spread; no secret depends on it. */
function hash(word: string) {
  let value = 2166136261
  for (const char of word) value = Math.imul(value ^ char.codePointAt(0)!, 16777619)
  return value >>> 0
}

export function fakeEmbedding(text: string, dimensions = FAKE_DIMENSIONS): number[] {
  const vector = new Array<number>(dimensions).fill(0)
  // Without a word that it knows, a text is still not nothing.
  vector[dimensions - 1] = 0.2
  const own = dimensions - FIELDS.length - 1
  for (const word of new Set(words(text))) {
    const fields = FIELDS.flatMap((field, index) => (field.has(word) ? [index] : []))
    for (const index of fields) vector[index] += 1
    if (!fields.length && word.length > 3) vector[FIELDS.length + (hash(word) % own)] += 0.15
  }
  return vector
}
