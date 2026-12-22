import dns from 'node:dns'
import https from 'node:https'
import type { IncomingMessage } from 'node:http'
import { isIP } from 'node:net'
import { bareHost, isPublicAddress } from '#domain/public_address'

/**
 * Requests to an address that a stranger typed in, such as a company's own
 * model or a webhook. Without this, the server would be their way into its
 * own network.
 *
 * - https only, without a user name in the address
 * - the name is looked up once, every address it has must be public, and the
 *   connection goes to exactly the address that was checked. A name that
 *   answers differently the second time ("rebinding") changes nothing,
 *   because there is no second time.
 * - redirects are never followed; the caller gets the 3xx
 * - one deadline for all of it, and a limit for the size of the answer
 *
 * Not covered: the server's own public address counts as public, so a
 * service that listens there has to protect itself, as it does from everybody.
 */

export type SafeFetchReason =
  /** Not https, or not a public server. Trying again does not help. */
  'address' | 'timeout' | 'unreachable' | 'too_large'

/** The message is safe to show: it does not say what a name leads to. */
export class SafeFetchError extends Error {
  constructor(
    readonly reason: SafeFetchReason,
    message: string
  ) {
    super(message)
  }
}

export type SafeRequest = {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  /** For everything: looking up, connecting, sending and reading. */
  timeoutMs: number
  /** An answer with more bytes than this is given up on. */
  maxBytes: number
}

export type SafeResponse = { status: number; headers: Headers; text: string }

/**
 * What tests replace, to have a server on this machine to talk to. Nothing in
 * the app passes any of it.
 */
export type SafeFetchParts = {
  lookup?: (host: string) => Promise<Array<{ address: string; family: number }>>
  isAllowed?: (address: string) => boolean
  ca?: string
}

const NOT_PUBLIC = 'The address does not lead to a public server.'

export function createSafeFetch(parts: SafeFetchParts = {}) {
  const lookup =
    parts.lookup ??
    ((host: string) => dns.promises.lookup(host, { all: true, hints: dns.ADDRCONFIG }))
  const isAllowed = parts.isAllowed ?? isPublicAddress

  /** The one address to connect to, checked. */
  async function resolve(host: string): Promise<string> {
    if (isIP(host)) {
      if (!isAllowed(host)) throw new SafeFetchError('address', NOT_PUBLIC)
      return host
    }
    let found: Array<{ address: string; family: number }>
    try {
      found = await lookup(host)
    } catch (error) {
      const { code } = error as { code?: string }
      if (code === 'EAI_AGAIN') {
        throw new SafeFetchError('unreachable', 'The name of the server could not be looked up.')
      }
      // The same words as for a private one: whether a name exists in this
      // network is nobody's business.
      throw new SafeFetchError('address', NOT_PUBLIC)
    }
    // One private address among public ones is no accident.
    if (found.length === 0 || !found.every(({ address }) => isAllowed(address))) {
      throw new SafeFetchError('address', NOT_PUBLIC)
    }
    // IPv4 first: many servers have an IPv6 route that leads nowhere.
    return (found.find(({ family }) => family === 4) ?? found[0]).address
  }

  return async function safeFetch(address: string, request: SafeRequest): Promise<SafeResponse> {
    const url = parse(address)
    const deadline = AbortSignal.timeout(request.timeoutMs)
    try {
      const target = await orDeadline(resolve(bareHost(url)), deadline)
      const response = await send(url, target, request, deadline)
      return {
        status: response.statusCode!,
        headers: toHeaders(response),
        text: await readLimited(response, request.maxBytes),
      }
    } catch (error) {
      if (deadline.aborted) {
        const seconds = Math.round(request.timeoutMs / 1000)
        throw new SafeFetchError('timeout', `No answer within ${seconds} seconds.`)
      }
      if (error instanceof SafeFetchError) throw error
      // Only the code: a message can quote a header, and with it a key.
      const { code } = error as { code?: string }
      throw new SafeFetchError('unreachable', `Could not connect${code ? ` (${code})` : ''}.`)
    }
  }

  function send(url: URL, target: string, request: SafeRequest, signal: AbortSignal) {
    const host = bareHost(url)
    return new Promise<IncomingMessage>((done, fail) => {
      const outgoing = https.request(
        {
          // An address, so nothing is looked up again on the way.
          host: target,
          port: url.port || 443,
          path: url.pathname + url.search,
          method: request.method ?? 'GET',
          headers: {
            // No answer that unpacks to a thousand times its size.
            'accept-encoding': 'identity',
            ...request.headers,
            ...(request.body === undefined
              ? {}
              : { 'content-length': String(Buffer.byteLength(request.body)) }),
            'host': url.host,
          },
          // The certificate has to be for the name, not for the address.
          ...(isIP(host) ? {} : { servername: host }),
          ca: parts.ca,
          // A connection of its own, never one that is still open from before.
          agent: false,
          signal,
        },
        done
      )
      outgoing.on('error', fail)
      outgoing.on('close', () => fail(new Error('closed')))
      outgoing.end(request.body)
    })
  }
}

export const safeFetch = createSafeFetch()

function parse(address: string): URL {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    throw new SafeFetchError('address', 'This is not an address.')
  }
  if (url.protocol !== 'https:') {
    throw new SafeFetchError('address', 'The address must start with https://.')
  }
  if (url.username || url.password) {
    throw new SafeFetchError('address', 'The address must not contain a user name or password.')
  }
  return url
}

/** A lookup cannot be cancelled, but nobody has to wait for it. */
function orDeadline<Value>(work: Promise<Value>, deadline: AbortSignal): Promise<Value> {
  return new Promise((done, fail) => {
    deadline.addEventListener('abort', () => fail(deadline.reason), { once: true })
    work.then(done, fail)
  })
}

function toHeaders(response: IncomingMessage) {
  const headers = new Headers()
  for (let i = 0; i < response.rawHeaders.length; i += 2) {
    try {
      headers.append(response.rawHeaders[i], response.rawHeaders[i + 1])
    } catch {
      // A header that is none is left out.
    }
  }
  return headers
}

async function readLimited(response: IncomingMessage, maxBytes: number) {
  const chunks: Buffer[] = []
  let size = 0
  // Leaving the loop closes the connection.
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.byteLength
    if (size > maxBytes) {
      throw new SafeFetchError('too_large', 'The answer of the server was too large.')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}
