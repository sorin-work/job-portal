import type { IncomingHttpHeaders } from 'node:http'
import type { DocumentName, IdentityReason, IdentityStatus } from '#domain/identity'

/**
 * What an identity provider has to be able to do. docs/identity.md explains
 * how to add one.
 *
 * Implementations keep to three rules: the name goes back to the caller and
 * nowhere else, errors and logs carry codes and never the provider's text
 * (it can quote what the person entered), and every call gives up after a
 * few seconds.
 */
export interface IdentityProvider {
  /** Stored with every check and used in the webhook address. */
  readonly name: string
  /** What people read: "You go to the site of <label>". */
  readonly label: string

  /**
   * Starts a check. Called again with the same `reference` it must return
   * the same session, so a retry never pays for a second one.
   */
  createSession(options: { reference: string; returnUrl: string }): Promise<{
    sessionId: string
    url: string
  }>

  /**
   * Asks the provider how a session is doing. `url` is a fresh address of
   * the hosted page while the person can still use it.
   */
  readSession(sessionId: string): Promise<SessionState>

  /**
   * For providers where the address of an unfinished session is a call of
   * its own: `readSession` leaves `url` empty then, and this is asked when
   * the person wants to go on.
   */
  resumeSession?(sessionId: string): Promise<string | null>

  /**
   * Checks the signature over the raw body and says what the event means.
   * Null for a genuine event that does not matter to us. Throws
   * WebhookRejected for anything not proven to come from the provider.
   */
  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): IdentityEvent | null

  /**
   * Has the provider delete what it collected. Must succeed when that has
   * happened already.
   */
  redactSession(sessionId: string): Promise<void>
}

export type SessionState = {
  status: IdentityStatus
  reason: IdentityReason | null
  /** Only for a verified session, and only kept in memory. */
  name: DocumentName | null
  url: string | null
}

export type IdentityEvent = {
  sessionId: string
  status: IdentityStatus
  reason: IdentityReason | null
}

/** The provider did not answer, or not in a way that helps. */
export class IdentityProviderError extends Error {}

/** A webhook without a valid, recent signature. */
export class WebhookRejected extends Error {}
