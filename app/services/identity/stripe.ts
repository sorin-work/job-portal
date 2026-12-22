import type { IncomingHttpHeaders } from 'node:http'
import type { IdentityReason } from '#domain/identity'
import {
  IdentityProviderError,
  type IdentityEvent,
  type IdentityProvider,
  type SessionState,
} from '#services/identity/provider'
import { checkSignature } from '#services/identity/signature'

/**
 * Pinned, so a new default version of the account cannot change the shape
 * of what is read below.
 */
const API_VERSION = '2026-12-16.endive'

const REASONS: Record<string, IdentityReason> = {
  consent_declined: 'declined',
  under_supported_age: 'not_eligible',
  country_not_supported: 'not_eligible',
  document_expired: 'document_expired',
  document_unverified_other: 'document_unreadable',
  document_type_not_supported: 'document_not_supported',
  selfie_document_missing_photo: 'document_not_supported',
  selfie_face_mismatch: 'face_mismatch',
  selfie_unverified_other: 'face_unreadable',
  selfie_manipulated: 'face_unreadable',
}

/**
 * The part of a VerificationSession this file looks at. See
 * https://docs.stripe.com/api/identity/verification_sessions/object
 */
type VerificationSession = {
  id: string
  status: 'requires_input' | 'processing' | 'verified' | 'canceled'
  url: string | null
  last_error: { code: string | null } | null
  redaction: { status: string } | null
  verified_outputs?: { first_name: string | null; last_name: string | null } | null
}

type Options = {
  secretKey: string
  webhookSecret: string
  /** For tests, which talk to a local server. */
  baseUrl?: string
  timeoutMs?: number
}

/**
 * Stripe Identity over its HTTP API. Four calls and a signature do not need
 * the SDK.
 */
export default class StripeIdentity implements IdentityProvider {
  readonly name = 'stripe'
  readonly label = 'Stripe'

  #options: Options

  constructor(options: Options) {
    this.#options = options
  }

  async createSession({ reference, returnUrl }: { reference: string; returnUrl: string }) {
    const session = await this.#request('POST', '', {
      idempotencyKey: reference,
      params: {
        'type': 'document',
        // Without this only the document is checked, not that it belongs to
        // the person holding it.
        'options[document][require_matching_selfie]': 'true',
        'return_url': returnUrl,
        'client_reference_id': reference,
      },
    })
    if (!session.url) throw new IdentityProviderError('stripe: a new session without a url')
    return { sessionId: session.id, url: session.url }
  }

  async readSession(sessionId: string): Promise<SessionState> {
    let session: VerificationSession
    try {
      session = await this.#request('GET', `/${encodeURIComponent(sessionId)}`, {
        params: { 'expand[]': 'verified_outputs' },
      })
    } catch (error) {
      // Not in this account, for example after going from sandbox to live
      // keys. Cancelled lets the candidate start again.
      if (error instanceof StripeError && error.status === 404) {
        return { status: 'cancelled', reason: null, name: null, url: null }
      }
      throw error
    }
    const outputs = session.verified_outputs
    // Stripe answers "[redacted]" for the names of a redacted session.
    const readable = session.status === 'verified' && outputs && !session.redaction
    return {
      ...outcome(session),
      name: readable ? { first: outputs.first_name, last: outputs.last_name } : null,
      url: session.status === 'requires_input' ? session.url : null,
    }
  }

  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): IdentityEvent | null {
    const header = headers['stripe-signature']
    checkSignature(
      rawBody,
      Array.isArray(header) ? header.join(',') : header,
      this.#options.webhookSecret
    )

    const event = JSON.parse(rawBody) as {
      type?: string
      data?: { object?: VerificationSession }
    }
    const session = event.data?.object
    if (!session?.id) return null
    switch (event.type) {
      case 'identity.verification_session.processing':
      case 'identity.verification_session.verified':
      case 'identity.verification_session.requires_input':
      case 'identity.verification_session.canceled':
        return { sessionId: session.id, ...outcome(session) }
      default:
        // "created" and "redacted" are answers to what we asked for.
        return null
    }
  }

  async redactSession(sessionId: string) {
    const path = `/${encodeURIComponent(sessionId)}`
    try {
      await this.#request('POST', `${path}/redact`)
    } catch (error) {
      if (!(error instanceof StripeError) || error.status >= 500) throw error
      if (error.status === 404) return
      // Refused: done already, or still processing. Only the first is fine.
      const session = await this.#request('GET', path)
      if (!session.redaction) throw error
    }
  }

  async #request(
    method: 'GET' | 'POST',
    path: string,
    { params, idempotencyKey }: { params?: Record<string, string>; idempotencyKey?: string } = {}
  ): Promise<VerificationSession> {
    const base = this.#options.baseUrl ?? 'https://api.stripe.com'
    const url = new URL(`${base}/v1/identity/verification_sessions${path}`)
    const form = new URLSearchParams(params)
    if (method === 'GET') url.search = form.toString()

    let response: Response
    let body: any
    try {
      response = await fetch(url, {
        method,
        headers: {
          'authorization': `Bearer ${this.#options.secretKey}`,
          'stripe-version': API_VERSION,
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
        },
        body: method === 'POST' ? form : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(this.#options.timeoutMs ?? 8000),
      })
      body = await response.json()
    } catch (error) {
      throw new IdentityProviderError(`stripe: no answer (${(error as Error).name})`)
    }
    if (!response.ok) {
      throw new StripeError(response.status, body?.error?.code ?? body?.error?.type)
    }
    if (typeof body?.id !== 'string') throw new IdentityProviderError('stripe: odd answer')
    return body
  }
}

/** Holds the status and the code; the message could quote personal data. */
class StripeError extends IdentityProviderError {
  constructor(
    readonly status: number,
    code: unknown
  ) {
    super(`stripe: status ${status}, ${typeof code === 'string' ? code : 'no code'}`)
  }
}

/**
 * "requires_input" is both a session nobody has used yet and one whose last
 * attempt failed; the error tells them apart.
 */
function outcome(session: VerificationSession): Pick<SessionState, 'status' | 'reason'> {
  switch (session.status) {
    case 'verified':
    case 'processing':
      return { status: session.status, reason: null }
    case 'canceled':
      return { status: 'cancelled', reason: null }
    default:
      return session.last_error
        ? { status: 'failed', reason: REASONS[session.last_error.code ?? ''] ?? 'other' }
        : { status: 'pending', reason: null }
  }
}
