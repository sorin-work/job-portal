import { shorten } from '#domain/llm'
import { LlmFailed } from '#services/llm/errors'
import { SafeFetchError, safeFetch } from '#services/safe_fetch'

const MAX_ANSWER_BYTES = 4 * 1024 * 1024
const RETRY_AFTER_MS = 500
// Someone is waiting for a page, so a longer wait is their decision.
const LONGEST_WAIT_MS = 5000

/**
 * One JSON request to a model server. The address was typed by an admin, who
 * may point it at this machine, or by a company, who may not (`publicOnly`).
 * Redirects are not followed, since they could lead anywhere, and the answer
 * has a size limit. Throws LlmFailed for everything that is not a 2xx with
 * a JSON object.
 */
export async function postToModel(
  url: string,
  options: PostOptions & { body: unknown }
): Promise<Record<string, any>> {
  const bytes = await send(url, options, JSON.stringify(options.body), {
    'content-type': 'application/json',
    'accept': 'application/json',
  })
  return jsonAnswer(bytes)
}

/** The same with a file in it, as forms on the web send one. */
export async function postFormToModel(
  url: string,
  options: PostOptions & { form: FormData }
): Promise<Record<string, any>> {
  // Fetch writes the content type, because only it knows the boundary.
  const bytes = await send(url, options, options.form, {
    accept: 'application/json',
  })
  return jsonAnswer(bytes)
}

/** The same for an answer that is a file. */
export async function postForFile(
  url: string,
  options: PostOptions & { body: unknown; maxBytes: number }
): Promise<Buffer> {
  const bytes = await send(
    url,
    options,
    JSON.stringify(options.body),
    { 'content-type': 'application/json' },
    options.maxBytes
  )
  return bytes
}

type Answered = Pick<Response, 'status' | 'headers'>

type PostOptions = {
  headers: Record<string, string>
  timeoutSeconds: number
  secret: string | null
  publicOnly: boolean
}

async function send(
  url: string,
  options: PostOptions,
  body: string | FormData,
  headers: Record<string, string>,
  maxBytes = MAX_ANSWER_BYTES
): Promise<Buffer> {
  const all = { ...headers, ...options.headers }
  const timeoutMs = options.timeoutSeconds * 1000
  let response: Answered
  let bytes: Buffer
  try {
    if (options.publicOnly) {
      // A company's own model is only ever asked in JSON.
      if (typeof body !== 'string') throw new LlmFailed('setup')
      const answer = await safeFetch(url, {
        method: 'POST',
        headers: all,
        body,
        timeoutMs,
        maxBytes,
      })
      response = answer
      bytes = Buffer.from(answer.text)
    } else {
      const answer = await fetch(url, {
        method: 'POST',
        redirect: 'manual',
        headers: all,
        body,
        signal: AbortSignal.timeout(timeoutMs),
      })
      response = answer
      bytes = await readLimited(answer, maxBytes)
    }
  } catch (error) {
    throw fromNetworkError(error, options.timeoutSeconds)
  }

  if (response.status >= 300 && response.status < 400) {
    throw new LlmFailed('setup', {
      httpStatus: response.status,
      detail: `The server answered with a redirect (HTTP ${response.status}), which is not followed.`,
    })
  }
  if (response.status < 200 || response.status >= 300) {
    const text = bytes.toString('utf8')
    throw fromStatus(response, serverMessage(parseObject(text)) ?? text, options.secret)
  }
  return bytes
}

function jsonAnswer(bytes: Buffer): Record<string, any> {
  const body = parseObject(bytes.toString('utf8'))
  if (!body) {
    throw new LlmFailed('setup', {
      detail: 'The server answered, but not with JSON. Is this the address of the API?',
    })
  }
  return body
}

async function readLimited(response: Response, maxBytes: number): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0)
  const chunks: Uint8Array[] = []
  let size = 0
  // Node can iterate a web stream, the browser types do not know it.
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    // Leaving the loop cancels the stream.
    if (size > maxBytes) {
      throw new LlmFailed('rejected', { detail: 'The answer of the server was too large.' })
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function parseObject(text: string): Record<string, any> | null {
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

/** Servers agree on an `error` field, but not on what is in it. */
export function serverMessage(body: Record<string, any> | null): string | null {
  if (!body) return null
  for (const value of [body.error?.message, body.error, body.message, body.detail]) {
    if (typeof value === 'string' && value) return value
  }
  return null
}

function fromNetworkError(error: unknown, timeoutSeconds: number) {
  if (error instanceof LlmFailed) return error
  if (error instanceof SafeFetchError) return fromSafeFetch(error)
  const { name, cause } = error as Error & { cause?: { code?: string } }
  const code = cause?.code
  if (name === 'TimeoutError' || code === 'UND_ERR_HEADERS_TIMEOUT') {
    return new LlmFailed('timeout', {
      detail: `No answer within ${timeoutSeconds} seconds.`,
      retryAfterMs: 0,
    })
  }
  // Only the code: the message of a rejected header would contain the key.
  return new LlmFailed('unreachable', {
    detail: `Could not connect${code ? ` (${code})` : ''}.`,
    retryAfterMs: RETRY_AFTER_MS,
  })
}

function fromSafeFetch({ reason, message }: SafeFetchError) {
  switch (reason) {
    case 'address':
      return new LlmFailed('setup', { detail: message })
    case 'timeout':
      return new LlmFailed('timeout', { detail: message, retryAfterMs: 0 })
    case 'too_large':
      return new LlmFailed('rejected', { detail: message })
    case 'unreachable':
      return new LlmFailed('unreachable', { detail: message, retryAfterMs: RETRY_AFTER_MS })
  }
}

function fromStatus(response: Answered, said: string, secret: string | null) {
  const { status } = response
  const clean = secret ? said.replaceAll(secret, '[key]') : said
  const options = {
    httpStatus: status,
    detail: `HTTP ${status}${clean.trim() ? `: ${shorten(clean, 500)}` : ''}`,
  }
  if (status === 408 || status === 504) {
    return new LlmFailed('timeout', { ...options, retryAfterMs: retryWait(response) })
  }
  if (status === 429 || status === 529) {
    return new LlmFailed('busy', { ...options, retryAfterMs: retryWait(response) })
  }
  if (status >= 500) {
    return new LlmFailed('unreachable', { ...options, retryAfterMs: retryWait(response) })
  }
  if ([401, 402, 403, 404, 405].includes(status)) return new LlmFailed('setup', options)
  return new LlmFailed('rejected', options)
}

/**
 * How long to wait before the second try, or null when there should be none:
 * the server says so, or asks for more patience than a waiting page has.
 */
function retryWait(response: Answered): number | null {
  if (response.headers.get('x-should-retry') === 'false') return null
  const header = response.headers.get('retry-after')
  if (!header) return RETRY_AFTER_MS
  const seconds = Number(header)
  const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now()
  if (Number.isNaN(wait)) return RETRY_AFTER_MS
  return wait <= LONGEST_WAIT_MS ? Math.max(wait, 0) : null
}
