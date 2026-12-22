import { anthropicMessagesUrl } from '#domain/llm'
import { LlmFailed } from '#services/llm/errors'
import { postToModel } from '#services/llm/http'
import { countOrNull, type LlmAdapter } from '#services/llm/types'

/** https://platform.claude.com/docs/en/api/versioning */
const API_VERSION = '2026-10-21'

/**
 * Anthropic's Messages API. Nothing optional is sent: the sampling
 * parameters are gone in this version, and which `thinking` settings are
 * allowed differs per model, while leaving it out is right for all of them.
 */
export const askAnthropic: LlmAdapter = async (target, request) => {
  const body = await postToModel(anthropicMessagesUrl(target.baseUrl), {
    headers: {
      'anthropic-version': API_VERSION,
      ...(target.apiKey ? { 'x-api-key': target.apiKey } : {}),
    },
    body: {
      model: target.model,
      max_tokens: request.maxTokens,
      ...(request.system ? { system: request.system } : {}),
      messages: request.messages,
    },
    timeoutSeconds: target.timeoutSeconds,
    secret: target.apiKey,
    publicOnly: target.own,
  })
  const usage = {
    inputTokens: countOrNull(body.usage?.input_tokens),
    outputTokens: countOrNull(body.usage?.output_tokens),
  }

  if (body.stop_reason === 'refusal') {
    throw new LlmFailed('refused', {
      detail: 'The model refused (stop_reason: refusal).',
      usage,
    })
  }
  if (!Array.isArray(body.content)) {
    throw new LlmFailed('setup', { detail: 'The server did not answer in the Messages format.' })
  }
  return {
    // Thinking blocks come first and are not part of the answer.
    text: body.content
      .filter((block: any) => block?.type === 'text' && typeof block.text === 'string')
      .map((block: any) => block.text)
      .join('')
      .trim(),
    truncated: ['max_tokens', 'model_context_window_exceeded'].includes(body.stop_reason),
    usage,
  }
}
