import type { LlmKind, LlmMessage, LlmUsage } from '#domain/llm'
import type { LlmPrices } from '#domain/llm_usage'

/** A connection ready to be called, from the database or the environment. */
export type LlmTarget = LlmPrices & {
  id: number | 'env' | 'own'
  name: string
  kind: LlmKind
  baseUrl: string
  model: string
  apiKey: string | null
  timeoutSeconds: number
  thinkingTokens: number
  /** For reading aloud only; null is the usual one. */
  voice?: string | null
  /**
   * A company brought it. Its address comes from a stranger, so requests go
   * through safeFetch(), and the company pays for it.
   */
  own: boolean
}

/** On whose behalf a model is asked. Leave it out for what belongs to no company. */
export type LlmContext = {
  companyId?: number | null
  /**
   * Part of something that has begun and is worth nothing half done, such as
   * the next question of an interview. It goes on when the budget is used up.
   */
  underway?: boolean
  /**
   * False keeps the text away from the company's own model, for people who
   * were told that only the site's model gets it.
   */
  ownModel?: boolean
}

/** What goes over the wire; `maxTokens` includes the room for thinking. */
export type LlmRequest = { system: string; messages: LlmMessage[]; maxTokens: number }

export type LlmAnswer = { text: string; truncated: boolean; usage: LlmUsage }

/** One per format. A new kind of server is one more of these. */
export type LlmAdapter = (target: LlmTarget, request: LlmRequest) => Promise<LlmAnswer>

export function countOrNull(value: unknown) {
  const counted = Number.isInteger(value) && (value as number) >= 0
  // More than fits into the column is no count of tokens.
  return counted && (value as number) <= 2_000_000_000 ? (value as number) : null
}
