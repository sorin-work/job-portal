import type { LlmPurpose } from '#domain/llm'
import { demoCvAnswer } from '#database/demo/cv_data'
import type { LlmAnswer, LlmRequest } from '#services/llm/types'

/**
 * What LLM_KIND=fake answers, for trying a feature on your own machine
 * without a model. A feature that expects JSON puts an example of it here.
 */
const CANNED_ANSWERS: Record<LlmPurpose, (request: LlmRequest) => string> = {
  default: () => 'Hello! This is a canned answer, no model was asked.',
  interview: () =>
    'Can you tell me about a project you are proud of, and what your part in it was?',
  scoring: () => '{}',
  cv_import: ({ messages }) => JSON.stringify(demoCvAnswer(messages[0].content)),
  drafting: () => 'This is a canned draft, no model was asked.',
}

export async function askFake(purpose: LlmPurpose, request: LlmRequest): Promise<LlmAnswer> {
  return {
    text: CANNED_ANSWERS[purpose](request),
    truncated: false,
    usage: { inputTokens: null, outputTokens: null },
  }
}
