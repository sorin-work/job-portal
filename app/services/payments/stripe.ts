import type { IncomingHttpHeaders } from 'node:http'
import type { ReversalState } from '#domain/ledger'
import { WebhookRejected } from '#services/identity/provider'
import { checkSignature } from '#services/identity/signature'
import {
  PaymentProviderError,
  type AccountState,
  type CheckoutOptions,
  type PaymentEvent,
  type PaymentProvider,
  type PaymentState,
  type Reversal,
  type TransferOptions,
  type TransferState,
} from '#services/payments/provider'

/**
 * Pinned, so a new default version of the account cannot change the shape
 * of what is read below.
 */
const API_VERSION = '2026-12-16.endive'

/**
 * Two currencies without decimals that Stripe still wants in hundredths, see
 * https://docs.stripe.com/currencies#special-cases
 */
const IN_HUNDREDTHS = new Set(['ISK', 'UGX'])

/** The parts of Stripe's objects this file looks at. */
type Listed<T> = { data: T[]; has_more: boolean }
type PaymentIntent = {
  id: string
  status: string
  amount_received: number
  currency: string
  latest_charge: string | null
}
type CheckoutSession = {
  id: string
  livemode: boolean
  status: 'open' | 'complete' | 'expired'
  payment_status: 'paid' | 'unpaid' | 'no_payment_required'
  amount_total: number
  currency: string
  url: string | null
  payment_intent: PaymentIntent | null
}
type Refund = { id: string; amount: number; status: string | null }
type Dispute = {
  id: string
  amount: number
  status: string
  balance_transactions?: Array<{ amount: number }>
}
type Transfer = {
  id: string
  livemode: boolean
  amount: number
  amount_reversed: number
  currency: string
  metadata: Record<string, string>
}
type Account = {
  id: string
  livemode: boolean
  closed?: boolean | null
  configuration: {
    recipient?: {
      capabilities?: {
        stripe_balance?: {
          stripe_transfers?: {
            status: string
            status_details?: Array<{ code: string; resolution: string }>
          }
        }
      }
    } | null
  } | null
}

type Options = {
  secretKey: string
  /** Of the destination for events of our own account. */
  webhookSecret: string
  /** Of the destination for accounts of contractors, which Stripe keeps apart. */
  accountsWebhookSecret?: string
  /** The currencies in which the Stripe account keeps a balance. */
  currencies: string[]
  /** For tests, which talk to a local server. */
  baseUrl?: string
  timeoutMs?: number
}

/**
 * Stripe Connect over its HTTP API, with "separate charges and transfers":
 * the company pays the site, and once the money is there the contractor's
 * share is transferred to their connected account. Stripe pays it out to their
 * bank from there.
 *
 * This code has only ever talked to a stand-in; see docs/payments.md.
 */
export default class StripePayments implements PaymentProvider {
  readonly name = 'stripe'
  readonly label = 'Stripe'
  readonly test: boolean

  #options: Options

  constructor(options: Options) {
    this.#options = options
    this.test = !isLiveKey(options.secretKey)
  }

  takes(currency: string) {
    return this.#options.currencies.includes(currency.toUpperCase())
  }

  async createCheckout(options: CheckoutOptions) {
    const { reference, invoiceNumber, currency, returnUrl } = options
    const session = await this.#post<CheckoutSession>('/v1/checkout/sessions', reference, {
      'mode': 'payment',
      'client_reference_id': reference,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(toStripe(options.amount, currency)),
      'line_items[0][price_data][product_data][name]': `Invoice ${invoiceNumber}`,
      // Otherwise the company may be shown another currency than the invoice's.
      'adaptive_pricing[enabled]': 'false',
      'metadata[reference]': reference,
      'payment_intent_data[metadata][reference]': reference,
      // By this a lost transfer is found again.
      'payment_intent_data[transfer_group]': reference,
      'success_url': returnUrl,
      'cancel_url': returnUrl,
    })
    if (!session.url) throw new PaymentProviderError('stripe: a new session without a url', false)
    return { sessionId: session.id, url: session.url }
  }

  async readPayment(sessionId: string): Promise<PaymentState> {
    const session = await this.#get<CheckoutSession>(
      `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
      { 'expand[]': 'payment_intent' }
    )
    const intent = session.payment_intent
    const paid = session.payment_status === 'paid' && intent
    const currency = (paid ? intent.currency : session.currency).toUpperCase()
    return {
      status: statusOf(session),
      amount: fromStripe(paid ? intent.amount_received : session.amount_total, currency),
      currency,
      url: session.status === 'open' ? session.url : null,
      paymentId: intent?.id ?? null,
      sourceId: paid ? intent.latest_charge : null,
      reversals: paid ? await this.#reversals(intent.id, currency) : [],
    }
  }

  async #reversals(intent: string, currency: string): Promise<Reversal[]> {
    const query = { payment_intent: intent, limit: '100' }
    const [refunds, disputes] = await Promise.all([
      this.#get<Listed<Refund>>('/v1/refunds', query),
      this.#get<Listed<Dispute>>('/v1/disputes', query),
    ])
    if (refunds.has_more || disputes.has_more) {
      throw new PaymentProviderError('stripe: more than a hundred refunds of one payment', true)
    }
    return [
      ...refunds.data.map((refund) => ({
        id: refund.id,
        kind: 'refund' as const,
        // Stripe takes the money when the refund is made and gives it back if
        // the refund fails.
        state: ['failed', 'canceled'].includes(refund.status ?? '')
          ? ('none' as const)
          : ('gone' as const),
        amount: fromStripe(refund.amount, currency),
        undecided: ['pending', 'requires_action'].includes(refund.status ?? ''),
      })),
      ...disputes.data.map((dispute) => ({
        id: dispute.id,
        kind: 'dispute' as const,
        state: disputeState(dispute),
        amount: fromStripe(dispute.amount, currency),
        undecided: !DISPUTE_OVER.includes(dispute.status),
      })),
    ]
  }

  async closeCheckout(sessionId: string) {
    const path = `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`
    try {
      await this.#post(`${path}/expire`, `expire-${sessionId}`)
    } catch (error) {
      if (!(error instanceof StripeError) || error.status >= 500) throw error
      // Only an open session can be closed. Fine if it was closed before.
      const session = await this.#get<CheckoutSession>(path)
      if (session.status !== 'expired') throw error
    }
  }

  async createAccount(options: { reference: string; email: string; country: string }) {
    const account = await this.#send<Account>('POST', '/v2/core/accounts', {
      idempotencyKey: options.reference,
      json: {
        contact_email: options.email,
        // A small dashboard of Stripe's own, where the contractor sees their
        // payouts and changes their bank account.
        dashboard: 'express',
        identity: { country: options.country.toLowerCase() },
        configuration: {
          recipient: {
            capabilities: { stripe_balance: { stripe_transfers: { requested: true } } },
          },
        },
        // Stripe allows the express dashboard only with both of these.
        defaults: {
          responsibilities: { fees_collector: 'application', losses_collector: 'application' },
        },
        metadata: { reference: options.reference },
      },
    })
    return { accountId: account.id }
  }

  async readAccount(accountId: string): Promise<AccountState> {
    let account: Account
    try {
      account = await this.#get<Account>(`/v2/core/accounts/${encodeURIComponent(accountId)}`, {
        'include[0]': 'configuration.recipient',
      })
    } catch (error) {
      // Gone from this Stripe account: the contractor can start again.
      if (error instanceof StripeError && error.status === 404) return { status: 'closed' }
      throw error
    }
    if (account.closed) return { status: 'closed' }
    const transfers =
      account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers
    if (transfers?.status === 'active') return { status: 'ready' }
    const mustAct = transfers?.status_details?.some(
      (detail) => detail.resolution === 'provide_info'
    )
    return { status: transfers?.status === 'pending' && !mustAct ? 'checking' : 'incomplete' }
  }

  async accountUrl(options: {
    accountId: string
    page: 'setup' | 'dashboard'
    returnUrl: string
    refreshUrl: string
  }) {
    const { accountId, page, returnUrl, refreshUrl } = options
    const link = await this.#send<{ url: string; livemode: boolean }>(
      'POST',
      '/v2/core/account_links',
      {
        json: {
          account: accountId,
          use_case:
            page === 'setup'
              ? {
                  type: 'account_onboarding',
                  account_onboarding: { return_url: returnUrl, refresh_url: refreshUrl },
                }
              : { type: 'account_dashboard', account_dashboard: { refresh_url: refreshUrl } },
        },
      }
    )
    return link.url
  }

  async createTransfer(options: TransferOptions) {
    const transfer = await this.#post<Transfer>('/v1/transfers', options.reference, {
      'amount': String(toStripe(options.amount, options.currency)),
      'currency': options.currency.toLowerCase(),
      'destination': options.accountId,
      // Waits for this payment to settle instead of failing on an empty balance.
      'source_transaction': options.sourceId,
      'description': `Invoice ${options.invoiceNumber}`,
      'metadata[reference]': options.reference,
    })
    return transferState(transfer)
  }

  async findTransfer(options: { reference: string; paymentReference: string }) {
    const { data } = await this.#get<Listed<Transfer>>('/v1/transfers', {
      transfer_group: options.paymentReference,
      limit: '100',
    })
    const transfer = data.find(({ metadata }) => metadata?.reference === options.reference)
    if (!transfer) return null
    this.#checkMode(transfer)
    return transferState(transfer)
  }

  async readTransfer(transferId: string) {
    return transferState(
      await this.#get<Transfer>(`/v1/transfers/${encodeURIComponent(transferId)}`)
    )
  }

  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): PaymentEvent | null {
    this.#checkSignature(rawBody, headers)
    const event = JSON.parse(rawBody) as {
      id: string
      type: string
      livemode: boolean
      data?: { object?: any }
      related_object?: { id: string } | null
    }
    // Stripe sends events of both modes to some endpoints. One of the other
    // mode is genuine and none of our business.
    if (event.livemode === this.test) return null

    const object = event.data?.object
    if (/^v2\.core\.account[.[]/.test(event.type)) {
      const accountId = event.related_object?.id
      return accountId ? { id: event.id, about: { kind: 'account', accountId } } : null
    }
    if (event.type === 'account.updated' && object?.id) {
      return { id: event.id, about: { kind: 'account', accountId: object.id } }
    }
    if (event.type.startsWith('transfer.') && object?.id) {
      const reference = object.metadata?.reference ?? null
      return { id: event.id, about: { kind: 'transfer', reference, transferId: object.id } }
    }
    if (event.type.startsWith('checkout.session.') && object?.id) {
      return {
        id: event.id,
        about: {
          kind: 'payment',
          reference: object.metadata?.reference ?? object.client_reference_id ?? null,
          sessionId: object.id,
          paymentId: idOf(object.payment_intent),
        },
      }
    }
    if (/^(charge\.refunded|charge\.dispute\.|refund\.)/.test(event.type) && object) {
      return {
        id: event.id,
        about: {
          kind: 'payment',
          // Only a charge has it from the payment; the payment's id is enough.
          reference: object.metadata?.reference ?? null,
          sessionId: null,
          paymentId: idOf(object.payment_intent),
        },
      }
    }
    return null
  }

  #checkSignature(rawBody: string, headers: IncomingHttpHeaders) {
    const header = headers['stripe-signature']
    const signature = Array.isArray(header) ? header.join(',') : header
    const { webhookSecret, accountsWebhookSecret } = this.#options
    try {
      checkSignature(rawBody, signature, webhookSecret)
    } catch (error) {
      if (!accountsWebhookSecret || !(error instanceof WebhookRejected)) throw error
      checkSignature(rawBody, signature, accountsWebhookSecret)
    }
  }

  #get<T extends object>(path: string, query: Record<string, string> = {}) {
    return this.#send<T>('GET', path, { query })
  }

  #post<T extends object>(path: string, key: string, form: Record<string, string> = {}) {
    return this.#send<T>('POST', path, { idempotencyKey: key, form })
  }

  async #send<T extends object>(
    method: 'GET' | 'POST',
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
          'stripe-version': API_VERSION,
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
    this.#checkMode(body)
    return body
  }

  /** Lists carry the mode on their entries only, and a link may leave it out. */
  #checkMode(body: { livemode?: boolean; object?: string }) {
    if (body?.object === 'list') return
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
class StripeError extends PaymentProviderError {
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

function statusOf(session: CheckoutSession): PaymentState['status'] {
  if (session.status === 'open') return 'open'
  if (session.status === 'expired') return 'expired'
  if (session.payment_status === 'paid') return 'paid'
  // The form is filled in and the bank has not paid: either not yet or not at all.
  const intent = session.payment_intent?.status
  return intent === 'requires_payment_method' || intent === 'canceled' ? 'failed' : 'processing'
}

const DISPUTE_OVER = ['won', 'lost', 'warning_closed', 'prevented']

/** Inquiries take no money, so what counts is what left the balance. */
function disputeState(dispute: Dispute): ReversalState {
  const moved = (dispute.balance_transactions ?? []).reduce((sum, row) => sum + row.amount, 0)
  if (dispute.status === 'won') return 'none'
  if (dispute.status === 'lost') return 'gone'
  if (moved >= 0) return 'none'
  return DISPUTE_OVER.includes(dispute.status) ? 'gone' : 'held'
}

function transferState(transfer: Transfer): TransferState {
  const currency = transfer.currency.toUpperCase()
  return {
    transferId: transfer.id,
    amount: fromStripe(transfer.amount, currency),
    currency,
    reversed: fromStripe(transfer.amount_reversed, currency),
  }
}

function idOf(object: string | { id: string } | null | undefined): string | null {
  return typeof object === 'string' ? object : (object?.id ?? null)
}

function toStripe(amount: number, currency: string) {
  return IN_HUNDREDTHS.has(currency.toUpperCase()) ? amount * 100 : amount
}

function fromStripe(amount: number, currency: string) {
  if (!IN_HUNDREDTHS.has(currency)) return amount
  if (amount % 100) throw new PaymentProviderError('stripe: a fraction of a whole currency', false)
  return amount / 100
}
