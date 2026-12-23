import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getActiveTestOrFail } from '@japa/runner'
import LlmAssignment from '#models/llm_assignment'
import LlmConnection from '#models/llm_connection'
import { encryptKey } from '#services/llm/connections'
import { fakeEmbedding } from '#services/llm/fake_embeddings'

type Request = { model: string; input: string[] }
type Reply = Record<string, unknown> | { status: number; error: unknown }

/**
 * A server for embeddings on this machine. It answers with the canned vectors;
 * `answer` can be replaced, for a server that does something else.
 */
export async function embeddingServer(dimensions = 64) {
  const vectors = ({ input }: Request): Reply => ({
    data: input.map((text, index) => ({ index, embedding: fakeEmbedding(text, dimensions) })),
    usage: { prompt_tokens: input.join('').length },
  })
  const fake = {
    url: '',
    seen: [] as Array<{ url: string; authorization?: string; body: Request }>,
    /** Every text that was ever sent here. */
    texts: () => fake.seen.flatMap(({ body }) => body.input),
    vectors,
    answer: vectors as (request: Request) => Reply | Promise<Reply>,
  }
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString()) as Request
    fake.seen.push({ url: request.url!, authorization: request.headers.authorization, body })
    const reply = await fake.answer(body)
    const status = 'status' in reply ? (reply.status as number) : 200
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(reply))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  getActiveTestOrFail().cleanup(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
  return fake
}

let counter = 0

/** Chooses the model of a server for matching by meaning. */
export async function connectEmbeddings(server: { url: string }, model = 'embed-small') {
  const connection = await LlmConnection.create({
    name: `Embeddings ${++counter}`,
    kind: 'openai_compatible',
    baseUrl: server.url,
    model,
    apiKey: encryptKey('sk-test-0123456789'),
    timeoutSeconds: 5,
    thinkingTokens: 0,
    inputPrice: null,
    outputPrice: null,
    enabled: true,
  })
  await LlmAssignment.query().where('purpose', 'embedding').delete()
  await LlmAssignment.create({ purpose: 'embedding', connectionId: connection.id })
  return connection
}
