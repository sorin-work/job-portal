import type { IncomingHttpHeaders } from 'node:http'
import type { DocumentName, IdentityReason, IdentityStatus } from '#domain/identity'
import {
  IdentityProviderError,
  WebhookRejected,
  type IdentityEvent,
  type IdentityProvider,
  type SessionState,
} from '#services/identity/provider'
import { checkSignature } from '#services/identity/signature'

/**
 * Pinned, so an upgrade of the API key in the dashboard cannot change the
 * shape of what is read below.
 */
const API_VERSION = '2026-09-29'

/** Checks that read the name off a document instead of asking for it. */
const DOCUMENT_CHECKS = ['verification/government-id', 'verification/government-id-nfc']

/**
 * The parts of an answer this file looks at. See
 * https://docs.withpersona.com/api-reference/inquiries/retrieve-an-inquiry
 */
type Answer = {
  data: { id: string; attributes?: { 'status'?: string; 'redacted-at'?: string | null } }
  included?: Array<{
    type: string
    attributes?: { 'status'?: string; 'name-first'?: string | null; 'name-last'?: string | null }
  }>
  meta?: { 'one-time-link'?: string | null }
}

type Options = {
  apiKey: string
  /** An inquiry template, `itmpl_...`. */
  templateId: string
  webhookSecret: string
  /**
   * For templates without a workflow that approves or declines: reaching the
   * last screen then counts as verified.
   */
  completedIsVerified?: boolean
  /** For tests, which talk to a local server. */
  baseUrl?: string
  timeoutMs?: number
}

/**
 * Persona's hosted flow over its HTTP API. What a check here calls a session
 * is an "inquiry" there.
 */
export default class PersonaIdentity implements IdentityProvider {
  readonly name = 'persona'
  readonly label = 'Persona'

  #options: Options

  constructor(options: Options) {
    this.#options = options
  }

  async createSession({ reference, returnUrl }: { reference: string; returnUrl: string }) {
    const answer = await this.#request('POST', '', {
      idempotencyKey: reference,
      body: {
        data: {
          attributes: {
            'inquiry-template-id': this.#options.templateId,
            'redirect-uri': returnUrl,
            // To find the inquiry in the dashboard; it says nothing about
            // the person. `reference-id` is deprecated.
            'note': reference,
          },
        },
        meta: {
          // On by default. An account outlives its inquiries and would keep
          // the person's details after we asked to delete them.
          'auto-create-account': false,
          'auto-create-one-time-link': true,
        },
      },
    })
    const url = answer.meta?.['one-time-link']
    if (!url) throw new IdentityProviderError('persona: a new inquiry without a link')
    return { sessionId: answer.data.id, url }
  }

  async readSession(sessionId: string): Promise<SessionState> {
    let answer: Answer
    try {
      answer = await this.#request('GET', `/${encodeURIComponent(sessionId)}`, {
        // Only this. Without it the answer has photos, the document number
        // and the date of birth in it, which we do not want to have at all.
        params: {
          'include': 'verifications',
          'fields[inquiry]': 'status,redacted-at',
          'fields[verification]': 'status',
          ...Object.fromEntries(
            DOCUMENT_CHECKS.map((type) => [`fields[${type}]`, 'status,name-first,name-last'])
          ),
        },
      })
    } catch (error) {
      // Not in this environment, for example after going from the sandbox to
      // production. Cancelled lets the candidate start again.
      if (error instanceof PersonaError && error.status === 404) {
        return { status: 'cancelled', reason: null, name: null, url: null }
      }
      throw error
    }
    const attributes = answer.data.attributes ?? {}
    const outcome = this.#outcome(attributes.status)
    return {
      ...outcome,
      name:
        outcome.status === 'verified' && !attributes['redacted-at'] ? documentName(answer) : null,
      // A link is a call of its own, see resumeSession.
      url: null,
    }
  }

  /**
   * A link works once, and an inquiry expires after 25 of them, so one is
   * made only for a person who is about to use it.
   */
  async resumeSession(sessionId: string) {
    const path = `/${encodeURIComponent(sessionId)}/generate-one-time-link`
    const answer = await this.#request('POST', path, { body: {} })
    return answer.meta?.['one-time-link'] ?? null
  }

  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): IdentityEvent | null {
    checkSignatureSets(rawBody, headers['persona-signature'], this.#options.webhookSecret)

    const event = JSON.parse(rawBody) as {
      data?: { attributes?: { name?: string; payload?: { data?: { id?: string } } } }
    }
    const { name, payload } = event.data?.attributes ?? {}
    const sessionId = payload?.data?.id
    if (!sessionId) return null
    // By the name of the event: the attributes in the payload can be
    // blocked or spelled differently in the webhook's settings.
    switch (name) {
      case 'inquiry.completed':
        return { sessionId, ...this.#outcome('completed') }
      case 'inquiry.marked-for-review':
        return { sessionId, ...this.#outcome('needs_review') }
      case 'inquiry.approved':
      case 'inquiry.declined':
      case 'inquiry.failed':
      case 'inquiry.expired':
        return { sessionId, ...this.#outcome(name.slice('inquiry.'.length)) }
      default:
        // "created", "started" and "redacted" tell us nothing new.
        return null
    }
  }

  async redactSession(sessionId: string) {
    const path = `/${encodeURIComponent(sessionId)}`
    try {
      await this.#request('DELETE', path)
    } catch (error) {
      if (!(error instanceof PersonaError) || error.status >= 500) throw error
      if (error.status === 404) return
      // Refused, which is fine only if it has been done already.
      const { data } = await this.#request('GET', path, {
        params: { 'include': '', 'fields[inquiry]': 'redacted-at' },
      })
      if (!data.attributes?.['redacted-at']) throw error
    }
  }

  /**
   * "completed" says that the person reached the last screen. Whether the
   * document and the face passed is what "approved" says, which a workflow
   * or a person at Persona decides afterwards.
   */
  #outcome(status: string | undefined): {
    status: IdentityStatus
    reason: IdentityReason | null
  } {
    switch (status) {
      case 'approved':
        return { status: 'verified', reason: null }
      case 'completed':
        return {
          status: this.#options.completedIsVerified ? 'verified' : 'processing',
          reason: null,
        }
      case 'needs_review':
        return { status: 'processing', reason: null }
      case 'failed':
      case 'declined':
        return { status: 'failed', reason: 'other' }
      case 'expired':
        return { status: 'expired', reason: null }
      case 'created':
      case 'pending':
        return { status: 'pending', reason: null }
      default:
        // Persona may add values without a new version. Nothing we know
        // about is not a reason to call anyone verified or failed.
        throw new IdentityProviderError('persona: a status this app does not know')
    }
  }

  async #request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    {
      params,
      body,
      idempotencyKey,
    }: { params?: Record<string, string>; body?: object; idempotencyKey?: string } = {}
  ): Promise<Answer> {
    const base = this.#options.baseUrl ?? 'https://api.withpersona.com'
    const url = new URL(`${base}/api/v1/inquiries${path}`)
    url.search = new URLSearchParams(params).toString()

    let response: Response
    let answer: any
    try {
      response = await fetch(url, {
        method,
        headers: {
          'authorization': `Bearer ${this.#options.apiKey}`,
          'persona-version': API_VERSION,
          'key-inflection': 'kebab',
          'accept': 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(this.#options.timeoutMs ?? 8000),
      })
      if (!response.ok) await response.body?.cancel()
      else answer = await response.json()
    } catch (error) {
      throw new IdentityProviderError(`persona: no answer (${(error as Error).name})`)
    }
    if (!response.ok) throw new PersonaError(response.status)
    if (typeof answer?.data?.id !== 'string') {
      throw new IdentityProviderError('persona: odd answer')
    }
    return answer
  }
}

/** Holds the status only; the text could quote what the person entered. */
class PersonaError extends IdentityProviderError {
  constructor(readonly status: number) {
    super(`persona: status ${status}`)
  }
}

/**
 * The name from a document check that passed. The inquiry has name fields of
 * its own, but the person can edit those, so they prove nothing.
 */
function documentName(answer: Answer): DocumentName | null {
  const check = answer.included?.find(
    ({ type, attributes }) => DOCUMENT_CHECKS.includes(type) && attributes?.status === 'passed'
  )?.attributes
  const first = check?.['name-first'] || null
  const last = check?.['name-last'] || null
  return first || last ? { first, last } : null
}

/**
 * While a secret is being replaced the header has one `t=...,v1=...` set per
 * secret, separated by spaces, and each set has its own time.
 */
function checkSignatureSets(
  rawBody: string,
  header: string | string[] | undefined,
  secret: string
) {
  const sets = [header ?? []].flat().join(' ').split(/\s+/).filter(Boolean)
  let refused = new WebhookRejected('no usable signature header')
  for (const set of sets.slice(0, 5)) {
    try {
      return checkSignature(rawBody, set, secret)
    } catch (error) {
      if (!(error instanceof WebhookRejected)) throw error
      refused = error
    }
  }
  throw refused
}
