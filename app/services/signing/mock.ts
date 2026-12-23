import { randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { checkSignature, sign } from '#services/identity/signature'
import type { SigningProvider, SigningRequest, SigningSession } from '#services/signing/provider'

type Outcome = Omit<SigningSession, 'url'>

const PENDING: Outcome = { status: 'pending', signedName: null, recordHash: null }

/**
 * A provider for development and tests. Its page is a page of this app, and
 * a button there sends an event through the same signed webhook as a real
 * provider would. What was pressed is kept in memory.
 */
export default class MockSigning implements SigningProvider {
  readonly name = 'mock'
  readonly label = 'the test provider'

  #secret: string
  #sessions = new Map<string, Outcome>()

  constructor(options: { secret: string }) {
    this.#secret = options.secret
  }

  async createSession({ reference }: SigningRequest) {
    const sessionId = `mock_${reference}`
    return { sessionId, url: this.#url(sessionId) }
  }

  async readSession(sessionId: string): Promise<SigningSession> {
    const outcome = this.#sessions.get(sessionId) ?? PENDING
    return { ...outcome, url: outcome.status === 'pending' ? this.#url(sessionId) : null }
  }

  parseWebhook(rawBody: string, headers: IncomingHttpHeaders) {
    checkSignature(rawBody, headers['mock-signature'] as string | undefined, this.#secret)
    return { sessionId: String(JSON.parse(rawBody).sessionId) }
  }

  async cancelSession(sessionId: string) {
    this.#sessions.delete(sessionId)
  }

  /** Ends a session and returns the webhook request a real provider would send now. */
  finish(sessionId: string, outcome: Outcome) {
    this.#sessions.set(sessionId, outcome)
    const body = JSON.stringify({ id: randomUUID(), sessionId })
    const timestamp = Math.floor(Date.now() / 1000)
    return {
      body,
      headers: { 'mock-signature': `t=${timestamp},v1=${sign(body, this.#secret, timestamp)}` },
    }
  }

  #url(sessionId: string) {
    return `/signing/mock/${sessionId}`
  }
}
