import vine from '@vinejs/vine'
import {
  LLM_KINDS,
  LLM_PURPOSE_KEYS,
  LLM_THINKING_TOKENS,
  LLM_TIMEOUT,
  baseUrlProblem,
  type LlmPurpose,
} from '#domain/llm'
import { LLM_PRICE_MAX, OWN_TIMEOUT_MAX } from '#domain/llm_usage'
import { publicUrlProblem } from '#domain/public_address'
import { keysOf } from '#domain/job_options'

/** VineJS's own url rule refuses names like `ollama` or `localhost`. */
const modelAddress = vine.createRule((value, _, field) => {
  const problem = typeof value === 'string' ? baseUrlProblem(value) : null
  if (problem) field.report(problem, 'modelAddress', field)
})

/** The same for a company, which may not name a server in our network. */
const publicModelAddress = vine.createRule((value, _, field) => {
  const problem = typeof value === 'string' ? publicUrlProblem(value) : null
  if (problem) field.report(problem, 'publicModelAddress', field)
})

/** Dollars per million tokens, to six places. */
const price = (other: string) =>
  vine.number().range([0, LLM_PRICE_MAX]).decimal([0, 6]).optional().requiredIfExists(other)

const fields = () => ({
  kind: vine.enum(keysOf(LLM_KINDS)),
  model: vine.string().trim().minLength(1).maxLength(200),
  // It becomes an HTTP header, so nothing but plain visible characters.
  apiKey: vine
    .string()
    .trim()
    .maxLength(1000)
    .regex(/^[\x21-\x7e]+$/)
    .optional(),
  removeKey: vine.boolean().optional(),
  timeoutSeconds: vine.number().withoutDecimals().range([LLM_TIMEOUT.min, LLM_TIMEOUT.max]),
  thinkingTokens: vine
    .number()
    .withoutDecimals()
    .range([LLM_THINKING_TOKENS.min, LLM_THINKING_TOKENS.max]),
  // One without the other gives no cost.
  inputPrice: price('outputPrice'),
  outputPrice: price('inputPrice'),
})

export const llmConnectionValidator = vine.compile(
  vine.object({
    ...fields(),
    name: vine.string().trim().minLength(2).maxLength(80),
    baseUrl: vine.string().trim().maxLength(500).use(modelAddress()),
    voice: vine.string().trim().maxLength(100).optional(),
    enabled: vine.boolean().optional(),
  })
)

export const ownConnectionValidator = vine.compile(
  vine.object({
    ...fields(),
    baseUrl: vine.string().trim().maxLength(500).use(publicModelAddress()),
    // Somebody else's server must not hold up our work for five minutes.
    timeoutSeconds: vine.number().withoutDecimals().range([LLM_TIMEOUT.min, OWN_TIMEOUT_MAX]),
  })
)

const choice = () =>
  vine
    .string()
    .regex(/^(env|[1-9]\d{0,8})$/)
    .optional()

/** Per purpose a connection id, `env`, or nothing for "same as default". */
export const llmAssignmentsValidator = vine.compile(
  vine.object(
    Object.fromEntries(LLM_PURPOSE_KEYS.map((purpose) => [purpose, choice()])) as Record<
      LlmPurpose,
      ReturnType<typeof choice>
    >
  )
)
