import type { LlmPurpose } from '#domain/llm'
import type { LlmAnswer, LlmRequest } from '#services/llm/types'

/**
 * What LLM_KIND=fake answers, for trying a feature on your own machine
 * without a model. A feature that expects JSON puts an example of it here.
 */
const CANNED_ANSWERS: Record<LlmPurpose, (request: LlmRequest) => string> = {
  default: () => 'Hello! This is a canned answer, no model was asked.',
  interview: fakeInterviewer,
  scoring: fakeScorer,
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

/** Everything a prompt marks as text by people under this label. */
const fencedIn = (prompt: string, label: string) =>
  [
    ...prompt.matchAll(new RegExp(`<untrusted label="${label}">\\n([^]*?)\\n</untrusted>`, 'g')),
  ].map((match) => match[1])

/**
 * A different question each time, about the topic that is asked for, and a
 * follow-up when the last answer is shorter than sixty characters.
 */
function fakeInterviewer({ messages }: LlmRequest): string {
  const all = messages.map((message) => message.content).join('\n')
  const answers = fencedIn(all, 'answer')
  const topic = fencedIn(all, 'next topic').at(-1)
  const next = topic ? CANNED_QUESTIONS[answers.length % CANNED_QUESTIONS.length](topic) : ''
  if (!all.includes('"vague"')) return next || 'Can you tell me about a project you are proud of?'
  const vague = (answers.at(-1) ?? '').length < 60
  return JSON.stringify({
    vague,
    followUp: vague ? `Can you say more about that? (Canned follow-up ${answers.length})` : '',
    next,
  })
}

/**
 * Scores by length, which no real model should: more than sixty characters
 * are a 3, more than 200 a 4. The quote is the first sentence that is long
 * enough to count as one.
 */
function fakeScorer({ messages }: LlmRequest): string {
  const answers = fencedIn(messages.map((message) => message.content).join('\n'), 'answer')
  const length = answers.join(' ').length
  const quote = answers
    .flatMap((answer) => answer.split(/(?<=[.!?])\s+/))
    .find((sentence) => sentence.length >= 25)
  if (length < 60 || !quote) {
    return JSON.stringify({
      quotes: [],
      reason: 'This is a canned reason. The answers are short, so there is little to go by.',
      score: null,
    })
  }
  return JSON.stringify({
    quotes: [quote],
    reason:
      'This is a canned reason, no model was asked. The candidate wrote about the topic in some detail.',
    score: length > 200 ? 4 : 3,
  })
}

export async function askFake(purpose: LlmPurpose, request: LlmRequest): Promise<LlmAnswer> {
  return {
    text: CANNED_ANSWERS[purpose](request),
    truncated: false,
    usage: { inputTokens: null, outputTokens: null },
  }
}
