import app from '@adonisjs/core/services/app'
import encryption from '@adonisjs/core/services/encryption'
import env from '#start/env'
import LlmAssignment from '#models/llm_assignment'
import LlmConnection from '#models/llm_connection'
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
import type { LlmTarget } from '#services/llm/types'

const KEY_PURPOSE = 'llm_api_key'

export function encryptKey(key: string) {
  return encryption.encrypt(key, undefined, KEY_PURPOSE)
}

/** Null when there is no key, or none this app key can read any more. */
export function decryptKey(connection: LlmConnection): string | null {
  return connection.apiKey ? encryption.decrypt<string>(connection.apiKey, KEY_PURPOSE) : null
}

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
    voice: connection.voice,
  }
}

function within(value: number | undefined, range: { min: number; max: number; default: number }) {
  return Math.min(Math.max(value ?? range.default, range.min), range.max)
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
 */
export async function connectionFor(purpose: LlmPurpose): Promise<LlmTarget | null> {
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
