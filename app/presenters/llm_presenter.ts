import type CompanyLlmConnection from '#models/company_llm_connection'
import type LlmConnection from '#models/llm_connection'
import { keyHint } from '#domain/llm'
import { pricesInDollars } from '#domain/llm_usage'
import { decryptKey } from '#services/llm/connections'
import type { LlmTarget } from '#services/llm/types'

/** The key itself never leaves the server, only whether there is one. */
export function serializeConnection(connection: LlmConnection) {
  const key = decryptKey(connection)
  return {
    id: connection.id,
    name: connection.name,
    kind: connection.kind,
    baseUrl: connection.baseUrl,
    model: connection.model,
    timeoutSeconds: connection.timeoutSeconds,
    thinkingTokens: connection.thinkingTokens,
    ...pricesInDollars(connection),
    voice: connection.voice,
    enabled: connection.enabled,
    hasKey: connection.apiKey !== null,
    keyUnreadable: connection.apiKey !== null && key === null,
    keyHint: key ? keyHint(key) : '',
  }
}

export function serializeEnvConnection({
  target,
  problem,
}: {
  target: LlmTarget
  problem: string | null
}) {
  return {
    name: target.name,
    kind: target.kind,
    baseUrl: target.baseUrl,
    model: target.model,
    hasKey: target.apiKey !== null,
    keyHint: target.apiKey ? keyHint(target.apiKey) : '',
    ...pricesInDollars(target),
    problem,
  }
}

/** A company's own model, for its owners. Like above: never the key. */
export function serializeOwnConnection(connection: CompanyLlmConnection) {
  const key = decryptKey(connection)
  return {
    kind: connection.kind,
    baseUrl: connection.baseUrl,
    model: connection.model,
    timeoutSeconds: connection.timeoutSeconds,
    thinkingTokens: connection.thinkingTokens,
    ...pricesInDollars(connection),
    hasKey: connection.apiKey !== null,
    keyUnreadable: connection.apiKey !== null && key === null,
    keyHint: key ? keyHint(key) : '',
  }
}
