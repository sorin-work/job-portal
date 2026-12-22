import { chatCompletionsUrl, stripThinking } from '#domain/llm'
import { LlmFailed } from '#services/llm/errors'
import { postToModel, serverMessage } from '#services/llm/http'
import { countOrNull, type LlmAdapter } from '#services/llm/types'

type LimitField = 'max_tokens' | 'max_completion_tokens'

/** The field a model turned out to want, so only its first call asks twice. */
const learned = new Map<string, LimitField>()

/**
 * `max_tokens` is the name every server knows. OpenAI replaced it with
 * `max_completion_tokens` and its reasoning models refuse the old one.
 */
function firstGuess(url: string): LimitField {
  return new URL(url).hostname === 'api.openai.com' ? 'max_completion_tokens' : 'max_tokens'
}

function refusesField(error: unknown, field: LimitField) {
  return (
    error instanceof LlmFailed &&
    (error.httpStatus === 400 || error.httpStatus === 422) &&
    new RegExp(`\\b${field}\\b`).test(error.detail ?? '') &&
    /unsupported|not supported|unrecognized|unknown|unexpected|extra|not permitted|not allowed/i.test(
      error.detail ?? ''
    )
  )
}

/** Usually a string; Mistral's reasoning models send a list of parts. */
function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
}

/**
 * The chat completions format, reduced to what every server that claims it
 * understands: no JSON mode, no temperature, no tools.
 */
export const askOpenAiCompatible: LlmAdapter = async (target, request) => {
  const url = chatCompletionsUrl(target.baseUrl)
  const key = `${url} ${target.model}`

  const send = (field: LimitField) =>
    postToModel(url, {
      headers: target.apiKey ? { authorization: `Bearer ${target.apiKey}` } : {},
      body: {
        model: target.model,
        messages: request.system
          ? [{ role: 'system', content: request.system }, ...request.messages]
          : request.messages,
        [field]: request.maxTokens,
        stream: false,
      },
      timeoutSeconds: target.timeoutSeconds,
      secret: target.apiKey,
      publicOnly: target.own,
    })

  const field = learned.get(key) ?? firstGuess(url)
  let body: Record<string, any>
  try {
    body = await send(field)
  } catch (error) {
    if (!refusesField(error, field)) throw error
    const other = field === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens'
    body = await send(other)
    learned.set(key, other)
  }

  const usage = {
    inputTokens: countOrNull(body.usage?.prompt_tokens),
    outputTokens: countOrNull(body.usage?.completion_tokens),
  }
  const choice = body.choices?.[0]
  // OpenRouter reports a failing provider with a 200 and an error inside.
  const problem = choice?.error ? serverMessage({ error: choice.error }) : null
  if (!choice || choice.error || choice.finish_reason === 'error') {
    throw new LlmFailed('unreachable', {
      detail: problem ?? serverMessage(body) ?? 'The server sent no answer (no choices).',
      usage,
    })
  }
  if (choice.message?.refusal || choice.finish_reason === 'content_filter') {
    throw new LlmFailed('refused', {
      detail: 'The model or its content filter refused.',
      usage,
    })
  }
  return {
    text: stripThinking(contentText(choice.message?.content)),
    truncated: choice.finish_reason === 'length',
    usage,
  }
}
