import { randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import type { DocumentName } from '#domain/identity'
import type { IdentityEvent, IdentityProvider, SessionState } from '#services/identity/provider'
import { checkSignature, sign } from '#services/identity/signature'

type Outcome = Pick<SessionState, 'status' | 'reason' | 'name'>

/**
 * A provider for development and tests. Its "hosted page" is a page of this
 * app with a button per outcome, and pressing one sends an event through
 * the same signed webhook as a real provider would.
 *
 * What was pressed is kept in memory. After a restart a session is simply
 * one that nobody has finished yet.
 */
export default class MockIdentity implements IdentityProvider {
  readonly name = 'mock'
  readonly label = 'the test provider'

  #secret: string
  #sessions = new Map<string, Outcome>()

  constructor(options: { secret: string }) {
    this.#secret = options.secret
  }

  async createSession({ reference }: { reference: string }) {
    const sessionId = `mock_${reference}`
    return { sessionId, url: this.#url(sessionId) }
  }

  async readSession(sessionId: string): Promise<SessionState> {
    const outcome = this.#sessions.get(sessionId) ?? { status: 'pending', reason: null, name: null }
    const usable = outcome.status === 'pending' || outcome.status === 'failed'
    return { ...outcome, url: usable ? this.#url(sessionId) : null }
  }

  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): IdentityEvent | null {
    checkSignature(rawBody, headers['mock-signature'] as string | undefined, this.#secret)
    const { sessionId, status, reason } = JSON.parse(rawBody)
    return { sessionId, status, reason }
  }

  async redactSession(sessionId: string) {
    this.#sessions.delete(sessionId)
  }

  /**
   * Ends a session the way the button says and returns the webhook request
   * that a real provider would send now.
   */
  finish(sessionId: string, outcome: Omit<Outcome, 'name'> & { name?: DocumentName }) {
    this.#sessions.set(sessionId, { ...outcome, name: outcome.name ?? null })
    const body = JSON.stringify({
      id: randomUUID(),
      sessionId,
      status: outcome.status,
      reason: outcome.reason,
    })
    const timestamp = Math.floor(Date.now() / 1000)
    return {
      body,
      headers: { 'mock-signature': `t=${timestamp},v1=${sign(body, this.#secret, timestamp)}` },
    }
  }

  #url(sessionId: string) {
    return `/identity/mock/${sessionId}`
  }
}
