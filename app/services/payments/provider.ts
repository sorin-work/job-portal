import type { IncomingHttpHeaders } from 'node:http'
import type { ReversalState } from '#domain/ledger'

/**
 * What a payment provider has to be able to do. docs/payments.md explains how
 * to add one.
 *
 * Implementations keep to these rules. A call that creates something sends
 * the `reference` as its idempotency key, and the same reference with the same
 * data never does anything twice. Errors say whether it is certain that
 * nothing happened. Errors and logs carry codes and never the provider's text.
 * Every call gives up after a few seconds. An object of the other mode, test
 * instead of real money or the reverse, is an error and never an answer.
 */
export interface PaymentProvider {
  /** Stored with every payment and used in the webhook address. */
  readonly name: string
  /** What people read: "You go to the site of <label>". */
  readonly label: string
  /** True while no real money moves. */
  readonly test: boolean

  /** Whether money in this currency can come in and go out again. */
  takes(currency: string): boolean

  /** A page of the provider on which the company pays. */
  createCheckout(options: CheckoutOptions): Promise<{ sessionId: string; url: string }>

  /** All there is to know about a payment, refunds and disputes included. */
  readPayment(sessionId: string): Promise<PaymentState>

  /**
   * Makes sure that nobody can pay on that page any more. Throws when it is
   * too late for that.
   */
  closeCheckout(sessionId: string): Promise<void>

  /** An account at the provider that can receive payouts. */
  createAccount(options: {
    reference: string
    email: string
    country: string
  }): Promise<{ accountId: string }>

  readAccount(accountId: string): Promise<AccountState>

  /**
   * An address of the provider where the owner of the account enters or
   * changes their details. Works once and for minutes: never stored or mailed.
   */
  accountUrl(options: {
    accountId: string
    page: 'setup' | 'dashboard'
    returnUrl: string
    refreshUrl: string
  }): Promise<string>

  /** Sends the contractor's share to their account. */
  createTransfer(options: TransferOptions): Promise<TransferState>

  /** Looks for a transfer whose creation was never confirmed to us. */
  findTransfer(options: {
    reference: string
    paymentReference: string
  }): Promise<TransferState | null>

  readTransfer(transferId: string): Promise<TransferState>

  /**
   * Checks the signature over the raw body and says what the event is about.
   * It does not say what happened: that is asked for, because events come
   * late, twice and in any order. Null for a genuine event that does not
   * matter to us. Throws WebhookRejected for anything not proven to come from
   * the provider.
   */
  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): PaymentEvent | null
}

export type CheckoutOptions = {
  reference: string
  /** The only thing about the invoice that the provider is told. */
  invoiceNumber: string
  amount: number
  currency: string
  returnUrl: string
}

export type TransferOptions = {
  reference: string
  amount: number
  currency: string
  accountId: string
  /** Where the money comes from, as `PaymentState.sourceId` said. */
  sourceId: string
  invoiceNumber: string
}

export type PaymentState = {
  /**
   * `processing`: the company did its part and the money is not certain yet,
   * which takes days with a bank debit.
   */
  status: 'open' | 'processing' | 'paid' | 'failed' | 'expired'
  /** What was really paid, once it is paid. */
  amount: number
  currency: string
  /** The page to pay on, while it is open. */
  url: string | null
  paymentId: string | null
  sourceId: string | null
  reversals: Reversal[]
}

/** A refund or a dispute. */
export type Reversal = {
  id: string
  kind: 'refund' | 'dispute'
  state: ReversalState
  amount: number
  /** Nobody has decided yet. */
  undecided: boolean
}

export type AccountState = {
  /** `checking`: everything is entered and the provider is not done with it. */
  status: 'incomplete' | 'checking' | 'ready' | 'closed'
}

export type TransferState = {
  transferId: string
  amount: number
  currency: string
  /** How much of it the site has taken back. */
  reversed: number
}

export type PaymentEvent = {
  id: string
  about:
    | {
        kind: 'payment'
        reference: string | null
        sessionId: string | null
        paymentId: string | null
      }
    | { kind: 'account'; accountId: string }
    | { kind: 'transfer'; reference: string | null; transferId: string }
}

/**
 * The provider did not do what it was asked. `nothingHappened` is true only
 * when that is certain; after a timeout or a fault on its side it is not, and
 * then the same reference has to be used again.
 */
export class PaymentProviderError extends Error {
  constructor(
    message: string,
    readonly nothingHappened: boolean
  ) {
    super(message)
  }
}
