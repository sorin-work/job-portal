import type { IncomingHttpHeaders } from 'node:http'

/**
 * What an outside signing provider has to be able to do. docs/offers.md
 * explains how to add one.
 *
 * Without a provider the candidate accepts here by ticking a box and typing
 * their name. An offer keeps the way it was sent with.
 *
 * As with identity checks, errors and logs carry codes and never the
 * provider's text, and every call gives up after a few seconds.
 */
export interface SigningProvider {
  /** Stored with every offer and used in the webhook address; 16 characters at most. */
  readonly name: string
  /** What people read: "You sign on the site of <label>". */
  readonly label: string

  /**
   * Sends the document there. Called again with the same `reference` it must
   * return the same session, so a retry never makes a second one.
   */
  createSession(options: SigningRequest): Promise<{ sessionId: string; url: string }>

  /** Asks how a session is doing. `url` is there while the person can still sign. */
  readSession(sessionId: string): Promise<SigningSession>

  /**
   * Checks the signature over the raw body and says which session changed.
   * The app then asks for its state, so nothing in the event has to be
   * believed. Null for a genuine event that does not matter. Throws
   * WebhookRejected for anything not proven to come from the provider.
   */
  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): { sessionId: string } | null

  /** Ends a session nobody has signed and deletes it there. Must succeed when it is gone. */
  cancelSession(sessionId: string): Promise<void>
}

export type SigningRequest = {
  reference: string
  title: string
  /** The offer as the candidate sees it, a complete HTML document. */
  html: string
  /** SHA-256 of our record of the offer. It has to come back with the signature. */
  recordHash: string
  signer: { name: string; email: string }
  returnUrl: string
  /** After this moment the offer cannot be accepted any more. */
  expiresAt: Date
}

export type SigningSession = {
  status: 'pending' | 'signed' | 'refused'
  /** Who signed, and what. Only for a signed session. */
  signedName: string | null
  recordHash: string | null
  url: string | null
}

/** The provider did not answer, or not in a way that helps. */
export class SigningProviderError extends Error {}
