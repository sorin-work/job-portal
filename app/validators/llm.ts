import vine from '@vinejs/vine'
import {
  LLM_KINDS,
  LLM_PURPOSE_KEYS,
  LLM_THINKING_TOKENS,
  LLM_TIMEOUT,
  baseUrlProblem,
  type LlmPurpose,
} from '#domain/llm'
import { keysOf } from '#domain/job_options'

/** VineJS's own url rule refuses names like `ollama` or `localhost`. */
const modelAddress = vine.createRule((value, _, field) => {
  const problem = typeof value === 'string' ? baseUrlProblem(value) : null
  if (problem) field.report(problem, 'modelAddress', field)
})

export const llmConnectionValidator = vine.compile(
  vine.object({
    name: vine.string().trim().minLength(2).maxLength(80),
    kind: vine.enum(keysOf(LLM_KINDS)),
    baseUrl: vine.string().trim().maxLength(500).use(modelAddress()),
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
    voice: vine.string().trim().maxLength(100).optional(),
    enabled: vine.boolean().optional(),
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
