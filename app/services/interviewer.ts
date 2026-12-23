import vine from '@vinejs/vine'
import {
  LlmBadAnswer,
  LlmFailed,
  completeJson,
  completeText,
  type LlmContext,
} from '#services/llm/index'
import {
  cleanQuestion,
  planTurn,
  resolveTurn,
  type InterviewGuideCopy,
  type TurnVerdict,
} from '#domain/interview'
import {
  interviewSystemPrompt,
  judgePrompt,
  openingPrompt,
  type Exchange,
  type InterviewMaterial,
} from '#domain/interview_prompt'

const verdictValidator = vine.compile(
  vine.object({
    vague: vine.boolean(),
    followUp: vine.string().maxLength(5000).optional(),
    next: vine.string().maxLength(5000).optional(),
  })
)

export type NextTurn = {
  badVerdict: boolean
  connectionName: string | null
  model: string | null
  instructions: string | null
} & (
  | { kind: 'end'; reason: 'complete' | 'time' }
  | { kind: 'question'; topic: number; followUp: boolean; text: string }
)

/**
 * The next question of an interview, or its end. Knows nothing of the
 * database, so the trial run of an employer uses it as well.
 *
 * Asks the model at most three times: for a verdict on the last answer, and
 * when nothing usable comes back for a plain question, first with the
 * conversation and then without. Throws an LlmError when even that fails.
 * It can take minutes; hold no transaction.
 */
export async function nextTurn(
  input: {
    job: { title: string; description: string }
    guide: InterviewGuideCopy
    exchanges: Exchange[]
    secondsLeft: number
    followUps?: boolean
  },
  context: LlmContext = {}
): Promise<NextTurn> {
  const { guide, exchanges } = input
  const material: InterviewMaterial = {
    jobTitle: input.job.title,
    advert: input.job.description,
    topics: guide.topics,
    exchanges,
  }
  const plan = planTurn({
    topics: guide.topics.length,
    maxQuestions: guide.maxQuestions,
    asked: exchanges,
    secondsLeft: input.secondsLeft,
    followUps: input.followUps,
  })
  const about = { badVerdict: false, connectionName: null, model: null, instructions: null }
  if (plan.kind === 'end') return { ...about, ...plan }
  if (plan.kind === 'ask') return { ...about, ...(await openTopic(material, plan.topic, context)) }

  const judged = await judge(material, plan.topic, plan.next, context)
  const by = {
    badVerdict: judged === null,
    connectionName: judged?.connectionName ?? null,
    model: judged?.model ?? null,
    instructions: judged?.instructions ?? null,
  }
  const step = resolveTurn(plan, judged?.verdict ?? null)
  if (step.kind === 'end') return { ...by, kind: 'end', reason: 'complete' }
  if (step.text) return { ...by, ...step, text: step.text }
  return { ...by, ...(await openTopic(material, step.topic, context, judged === null)) }
}

async function judge(
  material: InterviewMaterial,
  topic: number,
  next: number | null,
  context: LlmContext
) {
  try {
    const result = await completeJson(
      {
        purpose: 'interview',
        system: interviewSystemPrompt(),
        messages: judgePrompt(material, topic, next),
        validator: verdictValidator,
        maxTokens: 800,
      },
      context
    )
    const verdict: TurnVerdict = result.data
    const { connectionName, model, instructions } = result
    return { verdict, connectionName, model, instructions }
  } catch (error) {
    if (error instanceof LlmBadAnswer || declined(error)) return null
    throw error
  }
}

async function openTopic(
  material: InterviewMaterial,
  topic: number,
  context: LlmContext,
  withoutConversation = false
) {
  const ask = async (conversation: boolean) => {
    const result = await completeText(
      {
        purpose: 'interview',
        system: interviewSystemPrompt(),
        messages: openingPrompt(material, topic, { conversation }),
        maxTokens: 500,
      },
      context
    )
    const text = cleanQuestion(result.text)
    if (!text) throw new LlmFailed('empty')
    return {
      kind: 'question' as const,
      topic,
      followUp: false,
      text,
      connectionName: result.connectionName,
      model: result.model,
      instructions: result.instructions,
    }
  }
  if (withoutConversation || material.exchanges.length === 0) return ask(false)
  try {
    return await ask(true)
  } catch (error) {
    if (declined(error)) return ask(false)
    throw error
  }
}

/**
 * The model is there but does not go on with this conversation: an answer
 * is offensive, or all of it is too long. The same request would fail again.
 */
function declined(error: unknown) {
  return (
    error instanceof LlmFailed &&
    ['refused', 'rejected', 'token_limit', 'empty'].includes(error.reason)
  )
}
