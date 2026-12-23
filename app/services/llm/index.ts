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
import { isFree } from '#domain/llm_usage'
import { askAnthropic } from '#services/llm/anthropic'
import { budgetIsReached } from '#services/llm/budget'
import { recordCall } from '#services/llm/calls'
import { ownTarget } from '#services/llm/company_connection'
import { connectionFor } from '#services/llm/connections'
import { LlmBadAnswer, LlmBudgetReached, LlmFailed, LlmUnavailable } from '#services/llm/errors'
import { askFake } from '#services/llm/fake'
import { rememberInstructions } from '#services/llm/instructions'
import { askOpenAiCompatible } from '#services/llm/openai'
import type { LlmAdapter, LlmAnswer, LlmContext, LlmRequest, LlmTarget } from '#services/llm/types'

export {
  LlmBadAnswer,
  LlmBudgetReached,
  LlmError,
  LlmFailed,
  LlmUnavailable,
} from '#services/llm/errors'
export type { LlmContext } from '#services/llm/types'

/** Enough for a page of text or a CV as JSON. */
const DEFAULT_MAX_TOKENS = 2000

/** Added to the instructions of every call that wants JSON. */
export const JSON_RULE =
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
  /** Fingerprint of what it was told. Store it next to the model. */
  instructions: string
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
  inputPrice: null,
  outputPrice: null,
  own: false,
}

/**
 * For audio.ts and embeddings.ts; features ask `llmAvailable`. Embeddings have no
 * stand-in here: their canned ones are always the same, so tests use those.
 */
export async function targetFor(
  purpose: LlmPurpose,
  context: LlmContext
): Promise<LlmTarget | null> {
  if (!standIn || purpose === 'embedding') return connectionFor(purpose, context)
  const own = await ownTarget(purpose, context)
  return own ?? (standIn.available(purpose) ? STAND_IN_TARGET : null)
}

/** Why no model can be asked: none is set up, or the budget is used up. */
export type LlmBlock = 'unavailable' | 'budget'

async function blockOf(target: LlmTarget | null, context: LlmContext): Promise<LlmBlock | null> {
  if (!target) return 'unavailable'
  if (context.underway || !context.companyId || target.own || isFree(target)) return null
  return (await budgetIsReached(context.companyId)) ? 'budget' : null
}

/**
 * Whether a feature can be used right now, for features that explain
 * themselves while the budget is used up instead of disappearing.
 */
export async function llmBlock(
  purpose: LlmPurpose,
  context: LlmContext = {}
): Promise<LlmBlock | null> {
  return blockOf(await targetFor(purpose, context), context)
}

export function errorOfBlock(block: LlmBlock) {
  return block === 'budget' ? new LlmBudgetReached() : new LlmUnavailable()
}

async function targetToAsk(purpose: LlmPurpose, context: LlmContext): Promise<LlmTarget> {
  const target = await targetFor(purpose, context)
  const block = await blockOf(target, context)
  if (block) throw errorOfBlock(block)
  return target!
}

/**
 * Whether a feature can be offered. Hide what needs a model when it is
 * false; true does not promise that the model answers, or that the company
 * has budget left (see `llmBlock`).
 */
export async function llmAvailable(
  purpose: LlmPurpose,
  context: LlmContext = {}
): Promise<boolean> {
  return (await targetFor(purpose, context)) !== null
}

/** Which of the site's models answers for a purpose at the moment, or null without one. */
export async function llmInUse(
  purpose: LlmPurpose
): Promise<{ connectionName: string; model: string } | null> {
  const target = await targetFor(purpose, {})
  return target && { connectionName: target.name, model: target.model }
}

/**
 * Asks the model of a purpose and returns its text. Throws LlmUnavailable
 * (LlmBudgetReached is one) or LlmFailed. This can take minutes: never hold a
 * database transaction or a row lock while waiting for it.
 *
 * `context` says for which company; without one the call is counted as the
 * site's own.
 */
export async function completeText(call: LlmCall, context: LlmContext = {}): Promise<LlmResult> {
  return ask(await targetToAsk(call.purpose, context), call, context)
}

/**
 * Asks for JSON and returns it as the validator's output. Say in `system`
 * which fields you want; no server's JSON mode is relied on. An answer that
 * does not fit goes back once with the reason, then LlmBadAnswer is thrown.
 */
export async function completeJson<Data>(
  call: LlmCall & { validator: JsonValidator<Data> },
  context: LlmContext = {}
): Promise<LlmResult & { data: Data }> {
  const target = await targetToAsk(call.purpose, context)
  const request = { ...call, system: `${call.system}\n\n${JSON_RULE}` }

  const first = await ask(target, request, context)
  const checked = await checkJson(first, call.validator)
  if ('data' in checked) return { ...first, data: checked.data }

  // Not checked against the budget again: half an answer is money for nothing.
  const correction: LlmCall = {
    ...request,
    messages: [
      ...call.messages,
      { role: 'assistant', content: first.text },
      {
        role: 'user',
        content: `That answer cannot be used: ${checked.problem} Send the whole corrected JSON value and nothing else.`,
      },
    ],
  }
  const second = await ask(target, correction, context)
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
 * Says hello to one connection, for the pages where they are set up. One try only, and the
 * answer or the reason is cut short: the address could be any server.
 */
export async function testConnection(
  target: LlmTarget,
  context: LlmContext = {},
  work: () => Promise<string> = () => sayHello(target, context)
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

async function sayHello(target: LlmTarget, context: LlmContext) {
  const { text } = await ask(
    target,
    {
      purpose: 'default',
      system: 'You are being tested. Answer in one short sentence.',
      messages: [{ role: 'user', content: 'Say hello.' }],
      maxTokens: 100,
    },
    context,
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
async function ask(
  target: LlmTarget,
  call: LlmCall,
  context: LlmContext,
  options = { tries: 2 }
): Promise<LlmResult> {
  const adapter = adapterFor(target, call.purpose)
  const messages = tidyMessages(call.messages)
  const fenced = hasUntrusted(call.system, ...messages.map((message) => message.content))
  const request: LlmRequest = {
    system: fenced ? `${call.system}\n\n${UNTRUSTED_RULE}` : call.system,
    messages,
    maxTokens: (call.maxTokens ?? DEFAULT_MAX_TOKENS) + target.thinkingTokens,
  }

  const instructions = await rememberInstructions(call.purpose, request.system)
  const about = { ...options, context, instructions }
  const answer = await withRetry(target, call.purpose, about, async () => {
    const said = await adapter(target, request)
    if (!said.text) throw emptyAnswer(said)
    return { result: said, usage: said.usage }
  })
  return { ...answer, model: target.model, connectionName: target.name, instructions }
}

/**
 * Calls a model, with a second try when that may help. The log gets the
 * numbers, never the prompt, the answer or what a server said, and so does the
 * table that the usage pages read. Every try is counted, since every try may
 * cost something.
 */
export async function withRetry<Result>(
  target: LlmTarget,
  purpose: LlmPurpose,
  {
    tries,
    context,
    instructions,
  }: {
    tries: number
    context: LlmContext
    /** For calls that have some; sound and vectors have none. */
    instructions?: string
  },
  work: () => Promise<{
    result: Result
    /** Left out when the price does not go by tokens. */
    usage?: LlmUsage
    /** More for the log. */
    numbers?: object
  }>
): Promise<Result> {
  for (let attempt = 1; ; attempt++) {
    const started = performance.now()
    const spent = () => Math.round(performance.now() - started)
    const entry = { purpose, connection: target.name, model: target.model, attempt }
    try {
      const { result, usage, numbers } = await work()
      const durationMs = spent()
      logger.info({ ...entry, durationMs, ...usage, ...numbers }, 'llm call')
      await recordCall({
        purpose,
        companyId: context.companyId,
        target,
        instructions,
        outcome: 'answered',
        usage: usage ?? null,
        durationMs,
      })
      return result
    } catch (error) {
      if (!(error instanceof LlmFailed)) throw error
      const durationMs = spent()
      logger.warn(
        { ...entry, durationMs, reason: error.reason, httpStatus: error.httpStatus },
        'llm call failed'
      )
      await recordCall({
        purpose,
        companyId: context.companyId,
        target,
        instructions,
        outcome: error.reason,
        usage: error.usage,
        durationMs,
      })
      if (target.own && error.reason === 'setup') {
        error.message = 'The AI model of this company is not set up correctly.'
      }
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
        usage: answer.usage,
      })
    : new LlmFailed('empty', { detail: 'The model sent an empty answer.', usage: answer.usage })
}
