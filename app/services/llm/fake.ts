import type { LlmPurpose } from '#domain/llm'
import { demoCvAnswer } from '#database/demo/cv_data'
import type { LlmAnswer, LlmRequest } from '#services/llm/types'

/**
 * What LLM_KIND=fake answers, for trying a feature on your own machine
 * without a model. A feature that expects JSON puts an example of it here.
 */
const CANNED_ANSWERS: Record<LlmPurpose, (request: LlmRequest) => string> = {
  default: () => 'Hello! This is a canned answer, no model was asked.',
  interview: fakeInterviewer,
  scoring: () => '{}',
  cv_import: ({ messages }) => JSON.stringify(demoCvAnswer(messages[0].content)),
  drafting: (request) => JSON.stringify(cannedDrafting(request)),
}

/** An advert with gaps, or two remarks on the advert that was sent. */
function cannedDrafting({ system, messages }: LlmRequest) {
  const sent = messages.map((message) => message.content).join('\n')
  if (system.includes('"remarks"')) {
    const lines =
      /label="description">\n([\s\S]*?)\n<\/untrusted>/.exec(sent)?.[1].split('\n') ?? []
    const [first, second] = lines.filter((line) => /[a-z]/i.test(line) && !line.startsWith('#'))
    const remark = (quote: string | undefined, kind: string, comment: string) =>
      quote ? [{ quote, kind, comment, suggestion: null }] : []
    return {
      remarks: [
        ...remark(first, 'wording', 'A canned remark, no model was asked. It is about the start.'),
        ...remark(second, 'unclear', 'Another canned remark, about the part after that.'),
      ],
    }
  }
  return {
    title: 'Canned Developer',
    description: [
      'A canned draft, no model was asked. [company description]',
      '## What you will do\n\n- Build and run our software\n- Review the work of your colleagues',
      '## What you bring\n\n- Experience with [tools]\n- Clear writing',
      '## What we offer\n\n- Salary: [salary range]\n- [benefits]\n- Work from [location]',
    ].join('\n\n'),
    tags: ['Software'],
    seniority: 'mid',
    location: null,
    remotePolicy: null,
    employmentType: null,
    salary: null,
    questions: [
      { prompt: 'Which project are you proudest of, and why?', kind: 'text', required: true },
      { prompt: 'Can you start within three months?', kind: 'yes_no', required: false },
    ],
  }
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
