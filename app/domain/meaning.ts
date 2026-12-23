/**
 * Matching by meaning: how alike two texts are, as numbers from an embedding
 * model. It only ever adds to a list or orders what it added; the match score
 * and its reasons come from matching.ts and know nothing about this. Shared
 * with the pages; what is put into the texts is in meaning_text.ts.
 */

/**
 * The explanation a candidate agreed to. Raise it when more is sent than it
 * says; everybody is asked again then and has no vector until they agree.
 */
export const MEANING_TERMS = 1

/**
 * Similarities of one model, by what is compared. Each model has a scale of
 * its own: what is a strong likeness for one is noise for another. So the scale
 * is measured with samples (meaning_samples.ts) and stored with the model.
 */
export type Scale = {
  /** Less alike than this is not alike. */
  floor: number
  /** As alike as an advert and somebody who does exactly that. */
  good: number
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * The scale from pairs that belong together and pairs that do not. The floor is
 * halfway between the two, or above nine in ten of the pairs that do not belong
 * together, whichever is higher: rather nothing than nonsense. Null for a model
 * that cannot tell them apart.
 */
export function scaleOf(related: number[], unrelated: number[]): Scale | null {
  const good = mean(related)
  const apart = mean(unrelated)
  const noise = [...unrelated].sort((a, b) => a - b)[Math.floor(unrelated.length * 0.9)]
  const floor = Math.max(apart + (good - apart) / 2, noise)
  // The comparison is also false for NaN.
  return good - floor > 0.01 ? { floor, good } : null
}

/** From 0, just alike enough, to 1. Null when it is not alike enough. */
export function closeness(similarity: number | null, { floor, good }: Scale): number | null {
  if (similarity === null || !(similarity >= floor)) return null
  return Math.min(1, (similarity - floor) / (good - floor))
}

/** Of vectors with the length 1, as they are stored. */
export function similarityOf(a: number[], b: number[]) {
  return a.reduce((sum, value, index) => sum + value * b[index], 0)
}

/**
 * What the closest meaning is worth on a candidate's own page, next to a match
 * score of up to 100. About as much as one of three skills, so an advert that
 * asks for most of somebody's skills stays above one that only sounds alike.
 * Not tuned on data. Lists for companies never mix the two, see
 * docs/semantic-matching.md.
 */
export const MEANING_POINTS = 30

type Ranked = { match: { known: boolean; score?: number }; closeness: number | null }

/** Best first for the candidate. Equal ones keep the order they came in. */
export function rankForCandidate<T extends Ranked>(entries: T[]): T[] {
  const points = ({ match, closeness: close }: T) =>
    (match.score ?? 0) + MEANING_POINTS * (close ?? 0)
  return [...entries].sort((a, b) => points(b) - points(a))
}

/**
 * Whether a search asks for exact words: a phrase in quotes, or a word to leave
 * out. Other words with the same meaning would be wrong then.
 */
export function wantsExactWords(query: string) {
  return /"|(?:^|\s)-\S/.test(query)
}

/**
 * About how many tokens a text is. English has four or more characters to
 * one, other languages fewer; three makes the estimate rather too high.
 */
export function estimateTokens(characters: number) {
  return Math.ceil(characters / 3)
}

/**
 * `ready`; `missing` when the database server has no pgvector; `not_created`
 * when it has, but nobody has switched it on in this database.
 */
export type ExtensionState = 'ready' | 'not_created' | 'missing'

export type VectorCounts = {
  adverts: number
  profiles: number
  waiting: number
  ready: number
  /** Texts the model did not take, in any length. */
  refused: number
}

/** The vectors of one model, for the admin. */
export type SpaceView = {
  model: string
  connectionName: string
  dimensions: number | null
  counts: VectorCounts
  problem: string | null
  /** False when nothing new can be computed: the connection is gone or changed. */
  reachable: boolean
}

export type VectorsOverview = {
  extension: ExtensionState
  /** The model that is chosen for this, if any. */
  chosen: { name: string; model: string } | null
  active: SpaceView | null
  building: SpaceView | null
  /** What starting would send, when the chosen model has no vectors yet. */
  estimate: { adverts: number; profiles: number; tokens: number; cost: number | null } | null
}
