import type { TextPurpose } from '#domain/llm'
import { demoCvAnswer } from '#database/demo/cv_data'
import type { LlmAnswer, LlmRequest } from '#services/llm/types'

/**
 * What LLM_KIND=fake answers, for trying a feature on your own machine
 * without a model. A feature that expects JSON puts an example of it here.
 */
const CANNED_ANSWERS: Record<TextPurpose, (request: LlmRequest) => string> = {
  default: () => 'Hello! This is a canned answer, no model was asked.',
  interview: fakeInterviewer,
  practice: fakePractice,
  scoring: fakeScorer,
  cv_import: ({ messages }) => JSON.stringify(demoCvAnswer(messages[0].content)),
  drafting: (request) => JSON.stringify(cannedDrafting(request)),
  rejection: cannedRejection,
  advert_question: cannedAdvertAnswer,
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

/** Everything a prompt marks as text by people under this label. */
const fencedIn = (prompt: string, label: string) =>
  [
    ...prompt.matchAll(new RegExp(`<untrusted label="${label}">\\n([^]*?)\\n</untrusted>`, 'g')),
  ].map((match) => match[1])

/** Repeats the start of the first note, which no real model should, to show the warning. */
function cannedRejection({ messages }: LlmRequest): string {
  const [note = ''] = fencedIn(messages.map((message) => message.content).join('\n'), 'note')
  const start = note.split(/\s+/).slice(0, 8).join(' ')
  return JSON.stringify({
    text: `This is a canned draft, no model was asked. The job needs more practice with the tools the advert names. ${start}.`,
  })
}

/** The first line that has a long word of the question in it, which is no way to find an answer. */
function cannedAdvertAnswer({ messages }: LlmRequest): string {
  const all = messages.map((message) => message.content).join('\n')
  const question = fencedIn(all, 'question of the visitor').at(-1) ?? ''
  const words = question.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []
  const texts = ['facts', 'advert', 'about the company', 'answer of the company']
  const quote = texts
    .flatMap((label) => fencedIn(all, label))
    .flatMap((text) => text.split(/\n|(?<=[.!?])\s+/))
    .find((line) => words.some((word) => line.toLowerCase().includes(word)))
  const answer = quote ? 'This is a canned answer, no model was asked.' : ''
  return JSON.stringify({ topic: 'job', answer, quote: quote ?? '' })
}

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

/** Three questions about the topic, and remarks that go by length. */
function fakePractice({ system, messages }: LlmRequest): string {
  const all = messages.map((message) => message.content).join('\n')
  const answers = fencedIn(all, 'answer')
  if (!system.includes('practise')) {
    const topic = [...fencedIn(all, 'next topic'), ...fencedIn(all, 'current topic')].at(-1) ?? ''
    if (answers.length === 0) return CANNED_QUESTIONS[0](topic)
    return answers.length === 1
      ? 'What was your own part in that?'
      : 'And what would you do differently today?'
  }
  return JSON.stringify({
    clear: 'You say what it was about. (Canned remark, no model was asked.)',
    missing:
      (answers.at(-1) ?? '').length < 60
        ? 'An example is missing, and what your own part in it was.'
        : 'What came of it in the end is not in there.',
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

export async function askFake(purpose: TextPurpose, request: LlmRequest): Promise<LlmAnswer> {
  const text = CANNED_ANSWERS[purpose](request)
  const sent = [request.system, ...request.messages.map((message) => message.content)].join('')
  return {
    text,
    truncated: false,
    // About four characters are a token, enough to try the usage pages with.
    usage: { inputTokens: Math.ceil(sent.length / 4), outputTokens: Math.ceil(text.length / 4) },
  }
}
