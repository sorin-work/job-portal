import vine from '@vinejs/vine'
import {
  LlmBadAnswer,
  LlmFailed,
  completeJson,
  type LlmContext,
  type LlmError,
} from '#services/llm/index'
import { gapBeforeAsking, judgeTopic, noScore, type Said, type TopicScore } from '#domain/scorecard'
import { scoringPrompt, scoringSystemPrompt } from '#domain/scorecard_prompt'
import type { LlmMessage } from '#domain/llm'
import { redactor, type Person } from '#domain/redaction'
import type { InterviewTopic } from '#domain/interview'
import type { Exchange } from '#domain/interview_prompt'

const verdictValidator = vine.compile(
  vine.object({
    quotes: vine.array(vine.string()),
    reason: vine.string().trim().minLength(1),
    score: vine.number().withoutDecimals().range([1, 5]).nullable(),
  })
)

export type Scored = {
  topics: TopicScore[]
  /** Null when no topic had anything to ask a model about. */
  connectionName: string | null
  model: string | null
}

/** What the model is told. A case has its own, see case_prompt.ts. */
export type ScoringPrompts = {
  system: string
  messages: (topic: InterviewTopic, said: Said[]) => LlmMessage[]
}

const INTERVIEW_PROMPTS: ScoringPrompts = {
  system: scoringSystemPrompt(),
  messages: scoringPrompt,
}

/**
 * Suggests a score for each topic of an interview. Knows nothing of the
 * database. Asks the model once per topic that was answered, so at most as
 * often as there are topics, and lets it correct each answer once.
 *
 * A topic the model cannot deal with is marked and the others go on. Throws
 * an LlmError when the model does not answer at all, or not usably for any
 * topic. `goOn` is asked before each topic; null when it said no. This can
 * take many minutes; hold no transaction.
 */
export async function scoreInterview(
  interview: { topics: InterviewTopic[]; exchanges: Exchange[] },
  person: Person,
  goOn: () => Promise<boolean> = async () => true,
  context: LlmContext = {},
  prompts: ScoringPrompts = INTERVIEW_PROMPTS
): Promise<Scored | null> {
  const redact = redactor(person)
  const topics: TopicScore[] = []
  let by: { connectionName: string; model: string } | null = null
  let problem: LlmError | null = null
  let asked = false

  for (const [index, topic] of interview.topics.entries()) {
    const exchanges = interview.exchanges.filter((exchange) => exchange.topic === index)
    const gap = gapBeforeAsking(exchanges)
    if (gap) {
      topics.push(noScore(topic, gap))
      continue
    }
    if (!(await goOn())) return null
    const said = exchanges.map(({ question, answer }) => ({
      question: redact(question),
      answer: redact(answer ?? ''),
    }))
    try {
      const { data, connectionName, model } = await completeJson(
        {
          purpose: 'scoring',
          system: prompts.system,
          messages: prompts.messages(topic, said),
          validator: verdictValidator,
          maxTokens: 1000,
        },
        // Only the first question can be too much for the budget: a card that
        // stops in the middle is thrown away and paid for again.
        { ...context, underway: context.underway || asked }
      )
      topics.push(judgeTopic(topic, data, said))
      by = { connectionName, model }
    } catch (error) {
      if (!isAboutThisTopic(error)) throw error
      problem = error
      topics.push(noScore(topic, 'failed'))
    }
    asked = true
  }

  // Not one usable answer: that is the model, not the topics.
  if (problem && !by) throw problem
  return { topics, connectionName: by?.connectionName ?? null, model: by?.model ?? null }
}

/**
 * The model is there and cannot deal with this text, which says nothing
 * about the next topic. After a timeout or a wrong key there is no point in
 * going on.
 */
function isAboutThisTopic(error: unknown): error is LlmBadAnswer | LlmFailed {
  if (error instanceof LlmBadAnswer) return true
  return (
    error instanceof LlmFailed &&
    ['refused', 'rejected', 'token_limit', 'empty'].includes(error.reason)
  )
}
