import { PaymentProviderError } from '#services/payments/provider'

/**
 * Requests to Stripe's HTTP API, for payments of invoices and for the plans of
 * employers. The two have keys of their own and share nothing but this code.
 */

/**
 * Pinned, so a new default version of the account cannot change the shape
 * of what is read.
 */
export const STRIPE_API_VERSION = '2026-12-16.endive'

type Options = {
  secretKey: string
  /** For tests, which talk to a local server. */
  baseUrl?: string
  timeoutMs?: number
}

type Mode = { livemode?: boolean; object?: string; deleted?: boolean }

export class StripeClient {
  /** True while no real money moves. */
  readonly test: boolean

  #options: Options

  constructor(options: Options) {
    this.#options = options
    this.test = !isLiveKey(options.secretKey)
  }

  get<T extends object>(path: string, query: Record<string, string> = {}) {
    return this.send<T>('GET', path, { query })
  }

  post<T extends object>(path: string, key: string, form: Record<string, string> = {}) {
    return this.send<T>('POST', path, { idempotencyKey: key, form })
  }

  /** Needs no key: what is gone cannot go twice. */
  delete<T extends object>(path: string) {
    return this.send<T>('DELETE', path, {})
  }

  async send<T extends object>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    request: {
      query?: Record<string, string>
      form?: Record<string, string>
      json?: object
      idempotencyKey?: string
    }
  ): Promise<T> {
    const url = new URL(`${this.#options.baseUrl ?? 'https://api.stripe.com'}${path}`)
    url.search = new URLSearchParams(request.query).toString()

    let response: Response
    let body: any
    try {
      response = await fetch(url, {
        method,
        headers: {
          'authorization': `Bearer ${this.#options.secretKey}`,
          'stripe-version': STRIPE_API_VERSION,
          ...(request.idempotencyKey ? { 'idempotency-key': request.idempotencyKey } : {}),
          ...(request.json ? { 'content-type': 'application/json' } : {}),
        },
        body: request.json
          ? JSON.stringify(request.json)
          : request.form && new URLSearchParams(request.form),
        redirect: 'error',
        signal: AbortSignal.timeout(this.#options.timeoutMs ?? 8000),
      })
      body = await response.json()
    } catch (error) {
      throw new PaymentProviderError(`stripe: no answer (${(error as Error).name})`, false)
    }
    if (!response.ok) {
      throw new StripeError(response.status, body?.error?.type, body?.error?.code)
    }
    this.checkMode(body)
    return body
  }

  /**
   * Lists carry the mode on their entries only, a deleted object has lost it,
   * and a link may leave it out.
   */
  checkMode(body: Mode) {
    if (body?.object === 'list') return
    if (body?.deleted === true && body.livemode === undefined) return
    if (body?.object === 'v2.core.account_link' && body.livemode === undefined) return
    if (typeof body?.livemode !== 'boolean') {
      throw new PaymentProviderError('stripe: odd answer', false)
    }
    if (body.livemode === this.test) {
      throw new PaymentProviderError('stripe: an answer from the other mode', false)
    }
  }
}

/** Holds the status and the code; the message could quote what somebody entered. */
export class StripeError extends PaymentProviderError {
  constructor(
    readonly status: number,
    type: unknown,
    code: unknown
  ) {
    const text = [code, type].find((value) => typeof value === 'string') ?? 'no code'
    // A conflict means that the same request is still being worked on, and an
    // idempotency error that it was made before with other data. Neither says
    // that nothing came of it.
    const unsure = status >= 500 || status === 409 || /idempotency/.test(`${type} ${code}`)
    super(`stripe: status ${status}, ${text}`, !unsure)
  }
}

/** Live and test keys say what they are. Anything else is a mistake. */
export function isLiveKey(key: string): boolean {
  const mode = /^(?:sk|rk)_(test|live)_/.exec(key)?.[1]
  if (!mode) throw new Error('A secret key of Stripe starts with sk_ or rk_ and test_ or live_.')
  return mode === 'live'
}
