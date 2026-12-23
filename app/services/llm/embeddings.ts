import { embeddingsUrl } from '#domain/llm'
import { LlmFailed } from '#services/llm/errors'
import { fakeEmbedding } from '#services/llm/fake_embeddings'
import { postToModel } from '#services/llm/http'
import { withRetry } from '#services/llm/index'
import { countOrNull, type LlmContext, type LlmTarget } from '#services/llm/types'

/**
 * Texts to vectors, in the format OpenAI introduced and nearly every other
 * server copied: `POST <address>/embeddings` with the model and a list of texts.
 * Only that is sent. A text is never an instruction here: the model writes
 * nothing, it only measures.
 */

/** Texts in one request. With more, the answer of a large model is too large. */
export const EMBEDDING_BATCH = 32

/** The most numbers a vector has that pgvector can compare. */
const MAX_DIMENSIONS = 16_000

/**
 * One vector per text, in the same order and each with the length 1. Throws
 * LlmFailed. Unlike `completeText` it takes the connection: vectors of two
 * models cannot be compared, so who asks has to know which one it is.
 */
export async function embedTexts(
  target: LlmTarget,
  texts: string[],
  options: { context?: LlmContext; tries?: number } = {}
): Promise<number[][]> {
  const { context = {}, tries = 2 } = options
  return withRetry(target, 'embedding', { tries, context }, async () => {
    const { vectors, tokens } = await ask(target, texts)
    return {
      result: vectors.map(toUnitLength),
      // Nothing is written, so the price of that does not matter.
      usage: { inputTokens: tokens, outputTokens: 0 },
      numbers: { texts: texts.length },
    }
  })
}

async function ask(target: LlmTarget, texts: string[]) {
  if (target.kind === 'fake') {
    const tokens = Math.ceil(texts.join('').length / 4)
    return { vectors: texts.map((text) => fakeEmbedding(text)), tokens }
  }
  const body = await postToModel(embeddingsUrl(target.baseUrl), {
    headers: target.apiKey ? { authorization: `Bearer ${target.apiKey}` } : {},
    body: { model: target.model, input: texts },
    timeoutSeconds: target.timeoutSeconds,
    secret: target.apiKey,
    publicOnly: target.own,
  })
  const tokens = countOrNull(body.usage?.prompt_tokens)
  return { vectors: readVectors(body, texts.length, tokens), tokens }
}

/** A vector in the place of another would match people with the wrong adverts. */
function readVectors(body: Record<string, any>, expected: number, tokens: number | null) {
  const wrong = (detail: string) =>
    new LlmFailed('setup', { detail, usage: { inputTokens: tokens, outputTokens: 0 } })
  const { data } = body
  if (!Array.isArray(data) || !data.every((item) => Array.isArray(item?.embedding))) {
    throw wrong('The server answered, but without vectors. Is this a model for embeddings?')
  }
  const places = new Map<number, number[]>(
    data.map((item, position) => [
      Number.isInteger(item.index) ? item.index : position,
      item.embedding,
    ])
  )
  const vectors = Array.from({ length: expected }, (_, index) => places.get(index))
  if (data.length !== expected || vectors.some((vector) => !vector)) {
    throw wrong(`The server answered with ${data.length} vectors for ${expected} texts.`)
  }
  const dimensions = vectors[0]!.length
  const usable = vectors.every(
    (vector) =>
      vector!.length === dimensions &&
      vector!.every((value) => Number.isFinite(value)) &&
      vector!.some((value) => value !== 0)
  )
  if (!usable || dimensions > MAX_DIMENSIONS) {
    throw wrong('The server answered with vectors that cannot be used.')
  }
  return vectors as number[][]
}

function toUnitLength(vector: number[]) {
  const length = Math.hypot(...vector)
  return vector.map((value) => value / length)
}

/** One try for the admin page. Throws LlmFailed. */
export async function testEmbedding(target: LlmTarget): Promise<string> {
  const [vector] = await embedTexts(target, ['Hello.'], { tries: 1 })
  return `It turned "Hello" into a vector of ${vector.length} numbers.`
}
