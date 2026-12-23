import type { IncomingHttpHeaders } from 'node:http'
import type { PriceState, SubscriptionState } from '#domain/plans'

/**
 * What a provider for the plans of employers has to be able to do. It is not
 * the one of app/services/payments, where companies pay contractors: that is
 * other money, with keys, events and tables of its own.
 *
 * The rules are the same, though. The same reference with the same data never
 * does anything twice. A call that fails throws a PaymentProviderError, which
 * says whether it is certain that nothing happened, and carries codes and never
 * the provider's text. Every call gives up after a few seconds. An object of the
 * other mode, test instead of real money or the reverse, is an error.
 */
export interface BillingProvider {
  /** Stored with every company that pays, and used in the webhook address. */
  readonly name: string
  /** What people read: "You go to the site of <label>". */
  readonly label: string
  /** True while no real money moves. */
  readonly test: boolean

  createCustomer(options: { reference: string; name: string }): Promise<{ customerId: string }>

  /**
   * All there is to know about a customer. `gone` when somebody deleted it at the
   * provider; one the provider has never heard of is an error, because then we
   * are asking in the wrong place.
   */
  readCustomer(customerId: string): Promise<CustomerState>

  /**
   * Ends every subscription now and deletes the customer with their card, so
   * that nothing is charged ever again. Fine if that was done before.
   */
  closeCustomer(customerId: string): Promise<void>

  /** A page of the provider on which a subscription begins. */
  createCheckout(options: {
    reference: string
    customerId: string
    price: string
    /** After paying, and after changing one's mind. */
    paidUrl: string
    backUrl: string
  }): Promise<CheckoutPage & { id: string }>

  readCheckout(id: string): Promise<CheckoutPage>

  /** Makes sure that nobody can pay on that page any more. Throws when it is too late. */
  closeCheckout(id: string): Promise<void>

  /** Where the owner changes the plan or the card, sees bills and cancels. Works for minutes. */
  portalUrl(options: { customerId: string; returnUrl: string }): Promise<string>

  /** Null when it is not a simple amount per time. */
  readPrice(price: string): Promise<PriceState | null>

  /**
   * Checks the signature over the raw body and says whom the event is about.
   * It does not say what happened: that is asked for, because events come late,
   * twice and in any order. Null for a genuine event that does not matter to us.
   * Throws WebhookRejected for anything not proven to come from the provider.
   */
  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): BillingEvent | null
}

export type CustomerState = { gone: boolean; subscriptions: SubscriptionState[] }

export type CheckoutPage = { status: 'open' | 'complete' | 'expired'; url: string | null }

export type BillingEvent = { id: string; customerId: string }
