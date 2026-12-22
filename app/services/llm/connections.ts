import app from '@adonisjs/core/services/app'
import env from '#start/env'
import LlmAssignment from '#models/llm_assignment'
import LlmConnection from '#models/llm_connection'
import { LLM_PRICE_MAX, priceFromDollars } from '#domain/llm_usage'
import {
  LLM_DEFAULT_URLS,
  LLM_THINKING_TOKENS,
  LLM_TIMEOUT,
  baseUrlProblem,
  isAudioPurpose,
  kindServes,
  type AudioPurpose,
  type LlmPurpose,
} from '#domain/llm'
import { ownTarget } from '#services/llm/company_connection'
import { decryptKey } from '#services/llm/keys'
import type { LlmContext, LlmTarget } from '#services/llm/types'

export { decryptKey, encryptKey } from '#services/llm/keys'

export function toTarget(connection: LlmConnection): LlmTarget {
  return {
    id: connection.id,
    name: connection.name,
    kind: connection.kind,
    baseUrl: connection.baseUrl,
    model: connection.model,
    apiKey: decryptKey(connection),
    timeoutSeconds: connection.timeoutSeconds,
    thinkingTokens: connection.thinkingTokens,
    inputPrice: connection.inputPrice,
    outputPrice: connection.outputPrice,
    own: false,
    voice: connection.voice,
  }
}

function within(value: number | undefined, range: { min: number; max: number; default: number }) {
  return Math.min(Math.max(value ?? range.default, range.min), range.max)
}

/** A price from the environment; one that makes no sense is an unknown one. */
function envPrice(dollars: number | undefined) {
  return dollars !== undefined && dollars >= 0 && dollars <= LLM_PRICE_MAX
    ? priceFromDollars(dollars)
    : null
}

/**
 * The connection described by the LLM_* variables, or null when there is
 * none. `problem` says why it cannot be used; it then counts as switched off.
 */
export function envConnection(): { target: LlmTarget; problem: string | null } | null {
  const kind = env.get('LLM_KIND') || 'openai_compatible'
  const model = env.get('LLM_MODEL')?.trim()
  if (!model && kind !== 'fake') return null

  const baseUrl = kind === 'fake' ? '' : env.get('LLM_BASE_URL')?.trim() || LLM_DEFAULT_URLS[kind]
  const target: LlmTarget = {
    id: 'env',
    name: 'Environment',
    kind,
    baseUrl,
    model: model || 'canned answers',
    apiKey: env.get('LLM_API_KEY')?.trim() || null,
    timeoutSeconds: within(env.get('LLM_TIMEOUT'), LLM_TIMEOUT),
    thinkingTokens: within(env.get('LLM_THINKING_TOKENS'), LLM_THINKING_TOKENS),
    inputPrice: envPrice(env.get('LLM_INPUT_PRICE')),
    outputPrice: envPrice(env.get('LLM_OUTPUT_PRICE')),
    own: false,
  }
  if (kind === 'fake') {
    return {
      target,
      problem: app.inProduction ? 'LLM_KIND=fake does not work in production.' : null,
    }
  }
  return { target, problem: baseUrlProblem(baseUrl) }
}

function usableEnvConnection() {
  const connection = envConnection()
  return connection && !connection.problem ? connection.target : null
}

/**
 * The connection for a purpose, or null when there is none to use. A purpose
 * with its own connection never falls back to another one: someone who sends
 * CVs to a model on their own machine and switches it off does not want them
 * sent elsewhere.
 *
 * Purposes with sound have only what was chosen for them, because the default
 * is a chat model. The canned answers are the exception: they do everything.
 *
 * A company's own connection comes first, and a broken one is not replaced
 * by the site's either.
 */
export async function connectionFor(
  purpose: LlmPurpose,
  context: LlmContext = {}
): Promise<LlmTarget | null> {
  const own = await ownTarget(purpose, context)
  if (own) return own
  if (isAudioPurpose(purpose)) return audioConnectionFor(purpose)
  const rows = await LlmAssignment.query()
    .whereIn('purpose', [purpose, 'default'])
    .preload('connection')
  const row =
    rows.find((item) => item.purpose === purpose) ?? rows.find((item) => item.purpose === 'default')
  if (!row || row.connectionId === null) return usableEnvConnection()
  return row.connection.enabled ? toTarget(row.connection) : null
}

async function audioConnectionFor(purpose: AudioPurpose): Promise<LlmTarget | null> {
  const row = await LlmAssignment.query().where('purpose', purpose).preload('connection').first()
  if (row && row.connectionId !== null) {
    const { connection } = row
    return connection.enabled && kindServes(connection.kind, purpose) ? toTarget(connection) : null
  }
  const canned = usableEnvConnection()
  return canned?.kind === 'fake' && kindServes('fake', purpose) ? canned : null
}
