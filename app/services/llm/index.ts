import { setTimeout as sleep } from 'node:timers/promises'
import logger from '@adonisjs/core/services/logger'
import { errors as vineErrors } from '@vinejs/vine'
import {
  UNTRUSTED_RULE,
  addUsage,
  extractJson,
  hasUntrusted,
  shorten,
  tidyMessages,
  type LlmMessage,
  type LlmPurpose,
  type LlmUsage,
  type TextPurpose,
} from '#domain/llm'
import { askAnthropic } from '#services/llm/anthropic'
import { connectionFor } from '#services/llm/connections'
import { LlmBadAnswer, LlmFailed, LlmUnavailable } from '#services/llm/errors'
import { askFake } from '#services/llm/fake'
import { askOpenAiCompatible } from '#services/llm/openai'
import type { LlmAdapter, LlmAnswer, LlmRequest, LlmTarget } from '#services/llm/types'

export { LlmBadAnswer, LlmError, LlmFailed, LlmUnavailable } from '#services/llm/errors'

/** Enough for a page of text or a CV as JSON. */
const DEFAULT_MAX_TOKENS = 2000

const JSON_RULE =
  'Answer with one JSON value and nothing else: no explanation before or after it, no code fence.'

export type LlmCall = {
  purpose: TextPurpose
  /** Instructions. Text written by people does not belong here. */
  system: string
  /** The conversation. Text written by people goes in through `untrusted()`. */
  messages: LlmMessage[]
  /** Room for the answer itself; the connection adds its room for thinking. */
  maxTokens?: number
}

/** What `vine.compile()` returns. */
type JsonValidator<Data> = { validate: (value: any) => Promise<Data> }

export type LlmResult = {
  text: string
  /** The answer hit its limit and stops in the middle. */
  truncated: boolean
  model: string
  connectionName: string
  usage: LlmUsage
}

/** Replaces the models in tests; see `fakeLlm()` in tests/helpers.ts. */
export type LlmStandIn = {
  available: (purpose: LlmPurpose) => boolean
  answer: (purpose: TextPurpose, request: LlmRequest) => Promise<LlmAnswer>
  /** What a recording says, and the sound for a text; without them both fail. */
  listen?: (fileName: string) => Promise<string>
  speak?: (text: string) => Promise<Buffer>
}

let standIn: LlmStandIn | null = null

export const currentStandIn = () => standIn

export function setLlmStandIn(replacement: LlmStandIn | null) {
  standIn = replacement
}

const STAND_IN_TARGET: LlmTarget = {
  id: 'env',
  name: 'Fake',
  kind: 'fake',
  baseUrl: '',
  model: 'fake-model',
  apiKey: null,
  timeoutSeconds: 1,
  thinkingTokens: 0,
}

/** For app/services/llm/audio.ts; features ask `llmAvailable`. */
export async function targetFor(purpose: LlmPurpose): Promise<LlmTarget | null> {
  if (standIn) return standIn.available(purpose) ? STAND_IN_TARGET : null
  return connectionFor(purpose)
}

/**
 * Whether a feature can be offered. Hide what needs a model when it is
 * false; true does not promise that the model answers.
 */
export async function llmAvailable(purpose: LlmPurpose): Promise<boolean> {
  return (await targetFor(purpose)) !== null
}

/**
 * Asks the model of a purpose and returns its text. Throws LlmUnavailable
 * or LlmFailed. This can take minutes: never hold a database transaction or
 * a row lock while waiting for it.
 */
export async function completeText(call: LlmCall): Promise<LlmResult> {
  const target = await targetFor(call.purpose)
  if (!target) throw new LlmUnavailable()
  return ask(target, call)
}

/**
 * Asks for JSON and returns it as the validator's output. Say in `system`
 * which fields you want; no server's JSON mode is relied on. An answer that
 * does not fit goes back once with the reason, then LlmBadAnswer is thrown.
 */
export async function completeJson<Data>(
  call: LlmCall & { validator: JsonValidator<Data> }
): Promise<LlmResult & { data: Data }> {
  const target = await targetFor(call.purpose)
  if (!target) throw new LlmUnavailable()
  const request = { ...call, system: `${call.system}\n\n${JSON_RULE}` }

  const first = await ask(target, request)
  const checked = await checkJson(first, call.validator)
  if ('data' in checked) return { ...first, data: checked.data }

  const second = await ask(target, {
    ...request,
    messages: [
      ...call.messages,
      { role: 'assistant', content: first.text },
      {
        role: 'user',
        content: `That answer cannot be used: ${checked.problem} Send the whole corrected JSON value and nothing else.`,
      },
    ],
  })
  const usage = addUsage(first.usage, second.usage)
  const checkedAgain = await checkJson(second, call.validator)
  if ('data' in checkedAgain) return { ...second, usage, data: checkedAgain.data }

  logger.warn(
    { purpose: call.purpose, connection: target.name, model: target.model },
    'llm answer was not the JSON asked for, twice'
  )
  throw new LlmBadAnswer()
}

async function checkJson<Data>(
  answer: LlmResult,
  validator: JsonValidator<Data>
): Promise<{ data: Data } | { problem: string }> {
  const value = extractJson(answer.text)
  if (value === undefined) {
    // The same limit would cut the second answer as well.
    if (answer.truncated) throw new LlmFailed('token_limit')
    return { problem: 'it is not one valid JSON value.' }
  }
  try {
    return { data: await validator.validate(value) }
  } catch (error) {
    if (!(error instanceof vineErrors.E_VALIDATION_ERROR)) throw error
    const messages = (error.messages as Array<{ field: string; message: string }>).map(
      ({ field, message }) => (field ? `${field}: ${message}` : message)
    )
    return { problem: shorten(messages.join('; '), 1000) }
  }
}

/**
 * Says hello to one connection, for the admin page. One try only, and the
 * answer or the reason is cut short: the address could be any server.
 */
export async function testConnection(
  target: LlmTarget,
  work: () => Promise<string> = () => sayHello(target)
): Promise<{ ok: boolean; text: string; durationMs: number }> {
  const started = performance.now()
  const done = (ok: boolean, text: string) => ({
    ok,
    text: shorten(text, 200),
    durationMs: Math.round(performance.now() - started),
  })
  try {
    return done(true, await work())
  } catch (error) {
    if (error instanceof LlmFailed) return done(false, error.detail ?? error.message)
    throw error
  }
}

async function sayHello(target: LlmTarget) {
  const { text } = await ask(
    target,
    {
      purpose: 'default',
      system: 'You are being tested. Answer in one short sentence.',
      messages: [{ role: 'user', content: 'Say hello.' }],
      maxTokens: 100,
    },
    { tries: 1 }
  )
  return text
}

function adapterFor(target: LlmTarget, purpose: TextPurpose): LlmAdapter {
  if (standIn) {
    const { answer } = standIn
    return (_, request) => answer(purpose, request)
  }
  if (target.kind === 'fake') return (_, request) => askFake(purpose, request)
  return target.kind === 'anthropic' ? askAnthropic : askOpenAiCompatible
}

/** One question to one connection. */
async function ask(target: LlmTarget, call: LlmCall, options = { tries: 2 }): Promise<LlmResult> {
  const adapter = adapterFor(target, call.purpose)
  const messages = tidyMessages(call.messages)
  const fenced = hasUntrusted(call.system, ...messages.map((message) => message.content))
  const request: LlmRequest = {
    system: fenced ? `${call.system}\n\n${UNTRUSTED_RULE}` : call.system,
    messages,
    maxTokens: (call.maxTokens ?? DEFAULT_MAX_TOKENS) + target.thinkingTokens,
  }

  const answer = await withRetry(target, call.purpose, options.tries, async () => {
    const said = await adapter(target, request)
    if (!said.text) throw emptyAnswer(said)
    return { result: said, numbers: said.usage }
  })
  return { ...answer, model: target.model, connectionName: target.name }
}

/**
 * Calls a model, with a second try when that may help. The log gets the
 * numbers, never the prompt, the answer or what a server said.
 */
export async function withRetry<Result>(
  target: LlmTarget,
  purpose: LlmPurpose,
  tries: number,
  work: () => Promise<{ result: Result; numbers: object }>
): Promise<Result> {
  for (let attempt = 1; ; attempt++) {
    const started = performance.now()
    const entry = { purpose, connection: target.name, model: target.model, attempt }
    try {
      const { result, numbers } = await work()
      logger.info(
        { ...entry, durationMs: Math.round(performance.now() - started), ...numbers },
        'llm call'
      )
      return result
    } catch (error) {
      if (!(error instanceof LlmFailed)) throw error
      logger.warn(
        {
          ...entry,
          durationMs: Math.round(performance.now() - started),
          reason: error.reason,
          httpStatus: error.httpStatus,
        },
        'llm call failed'
      )
      if (attempt >= tries || error.retryAfterMs === null) throw error
      await sleep(error.retryAfterMs)
    }
  }
}

function emptyAnswer(answer: LlmAnswer) {
  return answer.truncated
    ? new LlmFailed('token_limit', {
        detail:
          'The model used up its token limit before it wrote an answer, which reasoning models do. Raise the room for thinking.',
      })
    : new LlmFailed('empty', { detail: 'The model sent an empty answer.' })
}
