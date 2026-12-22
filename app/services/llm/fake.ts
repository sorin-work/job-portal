import type { LlmPurpose } from '#domain/llm'
import type { LlmAnswer, LlmRequest } from '#services/llm/types'

/**
 * What LLM_KIND=fake answers, for trying a feature on your own machine
 * without a model. A feature that expects JSON puts an example of it here.
 */
const CANNED_ANSWERS: Record<LlmPurpose, (request: LlmRequest) => string> = {
  default: () => 'Hello! This is a canned answer, no model was asked.',
  interview: fakeInterviewer,
  scoring: () => '{}',
  cv_import: () => '{}',
  drafting: () => 'This is a canned draft, no model was asked.',
}

const CANNED_QUESTIONS = [
  (topic: string) => `Let us start with this: ${topic}. Can you give me an example?`,
  (topic: string) => `The next topic is this: ${topic}. What was your own part in it?`,
  (topic: string) => `Now to something else: ${topic}. How did you go about it?`,
  (topic: string) => `Next: ${topic}. What was difficult about it?`,
  (topic: string) => `And this one: ${topic}. What would you do differently today?`,
]

/**
 * A different question each time, about the topic that is asked for, and a
 * follow-up when the last answer is shorter than sixty characters.
 */
function fakeInterviewer({ messages }: LlmRequest): string {
  const all = messages.map((message) => message.content).join('\n')
  const fenced = (label: string) =>
    [...all.matchAll(new RegExp(`<untrusted label="${label}">\\n([^]*?)\\n</untrusted>`, 'g'))].map(
      (match) => match[1]
    )
  const answers = fenced('answer')
  const topic = fenced('next topic').at(-1)
  const next = topic ? CANNED_QUESTIONS[answers.length % CANNED_QUESTIONS.length](topic) : ''
  if (!all.includes('"vague"')) return next || 'Can you tell me about a project you are proud of?'
  const vague = (answers.at(-1) ?? '').length < 60
  return JSON.stringify({
    vague,
    followUp: vague ? `Can you say more about that? (Canned follow-up ${answers.length})` : '',
    next,
  })
}

export async function askFake(purpose: LlmPurpose, request: LlmRequest): Promise<LlmAnswer> {
  return {
    text: CANNED_ANSWERS[purpose](request),
    truncated: false,
    usage: { inputTokens: null, outputTokens: null },
  }
}
