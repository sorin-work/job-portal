import { createHash } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import {
  SUBSCRIPTION_STATUSES,
  isLive,
  type PriceState,
  type SubscriptionState,
  type SubscriptionStatus,
} from '#domain/plans'
import { checkSignature } from '#services/identity/signature'
import { PaymentProviderError } from '#services/payments/provider'
import { StripeClient, StripeError } from '#services/stripe_client'
import type {
  BillingEvent,
  BillingProvider,
  CheckoutPage,
  CustomerState,
} from '#services/billing/provider'

/** The parts of Stripe's objects this file looks at. */
type Listed<T> = { data: T[]; has_more: boolean }
type Customer = { id: string; livemode?: boolean; deleted?: boolean }
type Price = {
  id: string
  livemode: boolean
  currency: string
  billing_scheme: string
  unit_amount: number | null
  recurring: {
    interval: PriceState['interval']
    interval_count: number
    usage_type: string
  } | null
  tax_behavior: string | null
}
type Subscription = {
  id: string
  livemode: boolean
  status: string
  created: number
  cancel_at: number | null
  cancel_at_period_end: boolean
  // The period has been on the items and not on the subscription since 2025.
  items: { data: Array<{ price: { id: string }; current_period_end: number }> }
}
type CheckoutSession = {
  id: string
  livemode: boolean
  status: CheckoutPage['status']
  url: string | null
}

type Options = {
  secretKey: string
  webhookSecret: string
  /** For tests, which talk to a local server. */
  baseUrl?: string
  timeoutMs?: number
}

/**
 * Stripe Billing over its HTTP API: Checkout for a new subscription and the
 * customer portal for everything after it, so no card data comes here.
 *
 * This code has only ever talked to a stand-in; see docs/plans.md.
 */
export default class StripeBilling implements BillingProvider {
  readonly name = 'stripe'
  readonly label = 'Stripe'
  readonly test: boolean

  #webhookSecret: string
  #api: StripeClient

  constructor({ webhookSecret, ...options }: Options) {
    this.#webhookSecret = webhookSecret
    this.#api = new StripeClient(options)
    this.test = this.#api.test
  }

  async createCustomer({ reference, name }: { reference: string; name: string }) {
    // No email address: Checkout asks for the one the bills should go to.
    // The company can be renamed between two tries, and one key with two names
    // would be refused for a day.
    const key = `${reference}-${createHash('sha256').update(name).digest('hex').slice(0, 12)}`
    const customer = await this.#api.post<Customer>('/v1/customers', key, {
      name,
      'metadata[reference]': reference,
    })
    return { customerId: customer.id }
  }

  async readCustomer(customerId: string): Promise<CustomerState> {
    // A deleted one can still be read. "Not found" means another Stripe account,
    // and nobody loses a plan over a wrong key.
    const customer = await this.#api.get<Customer>(
      `/v1/customers/${encodeURIComponent(customerId)}`
    )
    if (customer.deleted) return { gone: true, subscriptions: [] }
    const subscriptions = await this.#subscriptions(customerId)
    return { gone: false, subscriptions: subscriptions.map(subscriptionState) }
  }

  async #subscriptions(customer: string) {
    const list = await this.#api.get<Listed<Subscription>>('/v1/subscriptions', {
      customer,
      // The default leaves out the ones that have ended.
      status: 'all',
      limit: '100',
    })
    for (const subscription of list.data) this.#api.checkMode(subscription)
    return list.data
  }

  async closeCustomer(customerId: string) {
    const { gone, subscriptions } = await this.readCustomer(customerId)
    if (gone) return
    // Deleting a customer ends the "active" ones, by the documentation. Those
    // that wait for a payment are ended by name, to be certain.
    for (const { id, status } of subscriptions) {
      if (isLive(status)) await this.#api.delete(`/v1/subscriptions/${encodeURIComponent(id)}`)
    }
    await this.#api.delete(`/v1/customers/${encodeURIComponent(customerId)}`)
  }

  async createCheckout(options: Parameters<BillingProvider['createCheckout']>[0]) {
    const { reference, customerId, price, paidUrl, backUrl } = options
    const session = await this.#api.post<CheckoutSession>('/v1/checkout/sessions', reference, {
      'mode': 'subscription',
      'customer': customerId,
      'client_reference_id': reference,
      'line_items[0][price]': price,
      'line_items[0][quantity]': '1',
      // Otherwise the page may ask for another currency than ours says.
      'adaptive_pricing[enabled]': 'false',
      'metadata[reference]': reference,
      'subscription_data[metadata][reference]': reference,
      'success_url': paidUrl,
      'cancel_url': backUrl,
    })
    return { id: session.id, ...pageOf(session) }
  }

  async readCheckout(id: string) {
    return pageOf(
      await this.#api.get<CheckoutSession>(`/v1/checkout/sessions/${encodeURIComponent(id)}`)
    )
  }

  async closeCheckout(id: string) {
    const path = `/v1/checkout/sessions/${encodeURIComponent(id)}/expire`
    try {
      await this.#api.post(path, `expire-${id}`)
    } catch (error) {
      if (!(error instanceof StripeError) || error.status >= 500) throw error
      // Only an open page can be closed. Fine if it was closed before.
      const page = await this.readCheckout(id)
      if (page.status !== 'expired') throw error
    }
  }

  async portalUrl({ customerId, returnUrl }: { customerId: string; returnUrl: string }) {
    const session = await this.#api.send<{ url: string }>('POST', '/v1/billing_portal/sessions', {
      form: { customer: customerId, return_url: returnUrl },
    })
    return session.url
  }

  async readPrice(id: string): Promise<PriceState | null> {
    const price = await this.#api.get<Price>(`/v1/prices/${encodeURIComponent(id)}`)
    const { recurring, unit_amount: amount } = price
    if (price.billing_scheme !== 'per_unit' || amount === null) return null
    if (recurring?.usage_type !== 'licensed') return null
    return {
      amount,
      currency: price.currency.toUpperCase(),
      interval: recurring.interval,
      every: recurring.interval_count,
      plusTax: price.tax_behavior !== 'inclusive',
    }
  }

  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): BillingEvent | null {
    const header = headers['stripe-signature']
    const signature = Array.isArray(header) ? header.join(',') : header
    checkSignature(rawBody, signature, this.#webhookSecret)
    const event = JSON.parse(rawBody) as {
      id: string
      type: string
      livemode: boolean
      data?: { object?: { id?: string; customer?: string | { id: string } | null } }
    }
    // Stripe sends events of both modes to some endpoints. One of the other
    // mode is genuine and none of our business.
    if (event.livemode === this.test) return null
    const object = event.data?.object
    const customer = object?.customer
    const customerId =
      event.type === 'customer.deleted'
        ? object?.id
        : ABOUT_PLANS.test(event.type)
          ? typeof customer === 'string'
            ? customer
            : customer?.id
          : null
    return customerId ? { id: event.id, customerId } : null
  }
}

/** Those worth asking about. The same account may be used for other things. */
const ABOUT_PLANS =
  /^(customer\.subscription\.|checkout\.session\.|invoice\.(paid|payment_failed)$)/

function pageOf({ status, url }: CheckoutSession): CheckoutPage {
  return { status, url: status === 'open' ? url : null }
}

const dateOf = (seconds: number) => new Date(seconds * 1000)

function subscriptionState(subscription: Subscription): SubscriptionState {
  const { id, status, items, created } = subscription
  if (!SUBSCRIPTION_STATUSES.includes(status as SubscriptionStatus)) {
    throw new PaymentProviderError(`stripe: a subscription that is ${status}`, false)
  }
  const item = items.data[0]
  const periodEndsAt = item?.current_period_end ? dateOf(item.current_period_end) : null
  return {
    id,
    status: status as SubscriptionStatus,
    price: item?.price.id ?? null,
    periodEndsAt,
    // Which of the two is filled in depends on the billing mode.
    endsAt: subscription.cancel_at
      ? dateOf(subscription.cancel_at)
      : subscription.cancel_at_period_end
        ? periodEndsAt
        : null,
    createdAt: dateOf(created),
  }
}
