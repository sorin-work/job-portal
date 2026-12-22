import type { LlmKind, LlmMessage, LlmUsage } from '#domain/llm'

/** A connection ready to be called, from the database or the environment. */
export type LlmTarget = {
  id: number | 'env'
  name: string
  kind: LlmKind
  baseUrl: string
  model: string
  apiKey: string | null
  timeoutSeconds: number
  thinkingTokens: number
  /** For reading aloud only; null is the usual one. */
  voice?: string | null
}

/** What goes over the wire; `maxTokens` includes the room for thinking. */
export type LlmRequest = { system: string; messages: LlmMessage[]; maxTokens: number }

export type LlmAnswer = { text: string; truncated: boolean; usage: LlmUsage }

/** One per format. A new kind of server is one more of these. */
export type LlmAdapter = (target: LlmTarget, request: LlmRequest) => Promise<LlmAnswer>

export function countOrNull(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
