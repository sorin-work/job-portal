import { randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import db from '@adonisjs/lucid/services/db'
import { checkSignature, sign } from '#services/identity/signature'
import {
  PaymentProviderError,
  type AccountState,
  type CheckoutOptions,
  type PaymentEvent,
  type PaymentProvider,
  type PaymentState,
  type TransferOptions,
  type TransferState,
} from '#services/payments/provider'

type Checkout = CheckoutOptions & Pick<PaymentState, 'status' | 'reversals'>
type Transfer = TransferOptions & { paymentReference: string; reversed: number }
type Objects = { checkout: Checkout; account: AccountState; transfer: Transfer }

/** What the buttons on the mock's own pages do. */
export const MOCK_ACTIONS = {
  pay: 'Pay',
  pay_slowly: 'Pay by bank debit, which takes days',
  settle: 'The bank debit arrives',
  bounce: 'The bank debit fails',
  expire: 'Let the page expire',
  refund: 'Refund it all',
  dispute: 'Open a dispute',
  win: 'The dispute is won',
  lose: 'The dispute is lost',
  finish: 'Enter everything',
  check: 'Enter everything, still being checked',
  block: 'Something is missing',
} as const
export type MockAction = keyof typeof MOCK_ACTIONS

/**
 * A provider for development and tests that moves no money. Its "hosted
 * pages" are pages of this app with a button per thing that can happen, and
 * pressing one sends an event through the same signed webhook as a real
 * provider would.
 *
 * What happened is kept in a table of its own, because the worker that reads
 * it is another process than the one that shows the buttons.
 */
export default class MockPayments implements PaymentProvider {
  readonly name = 'mock'
  readonly label = 'the test provider'
  readonly test = true

  #secret: string

  constructor(options: { secret: string }) {
    this.#secret = options.secret
  }

  takes() {
    return true
  }

  async createCheckout(options: CheckoutOptions) {
    const sessionId = `mock_checkout_${options.reference}`
    await this.#create('checkout', sessionId, { ...options, status: 'open', reversals: [] })
    return { sessionId, url: checkoutUrl(sessionId) }
  }

  async readPayment(sessionId: string): Promise<PaymentState> {
    const { status, amount, currency, reversals } = await this.read('checkout', sessionId)
    return {
      status,
      amount,
      currency,
      reversals,
      url: status === 'open' ? checkoutUrl(sessionId) : null,
      paymentId: status === 'open' || status === 'expired' ? null : sessionId,
      sourceId: status === 'paid' ? sessionId : null,
    }
  }

  async closeCheckout(sessionId: string) {
    const checkout = await this.read('checkout', sessionId)
    if (checkout.status === 'expired') return
    if (checkout.status !== 'open') throw new PaymentProviderError('mock: too late', true)
    await this.#save(sessionId, { ...checkout, status: 'expired' })
  }

  async createAccount({ reference }: { reference: string }) {
    const accountId = `mock_account_${reference}`
    await this.#create('account', accountId, { status: 'incomplete' })
    return { accountId }
  }

  readAccount(accountId: string) {
    return this.read('account', accountId)
  }

  async accountUrl({ accountId }: { accountId: string }) {
    return `/payments/mock/account/${accountId}`
  }

  async createTransfer(options: TransferOptions) {
    const transferId = `mock_transfer_${options.reference}`
    const { reference } = await this.read('checkout', options.sourceId)
    await this.#create('transfer', transferId, {
      ...options,
      paymentReference: reference,
      reversed: 0,
    })
    return this.readTransfer(transferId)
  }

  async findTransfer({ reference }: { reference: string }) {
    const transferId = `mock_transfer_${reference}`
    const row = await db.from('payment_mock_objects').where('id', transferId).first()
    return row ? this.readTransfer(transferId) : null
  }

  async readTransfer(transferId: string): Promise<TransferState> {
    const { amount, currency, reversed } = await this.read('transfer', transferId)
    return { transferId, amount, currency, reversed }
  }

  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): PaymentEvent | null {
    checkSignature(rawBody, headers['mock-signature'] as string | undefined, this.#secret)
    return JSON.parse(rawBody)
  }

  /** Which buttons make sense now. */
  actionsFor(kind: 'checkout' | 'account', state: Checkout | AccountState): MockAction[] {
    if (kind === 'account') return ['finish', 'check', 'block']
    const { status, reversals } = state as Checkout
    if (status === 'open') return ['pay', 'pay_slowly', 'expire']
    if (status === 'processing') return ['settle', 'bounce']
    if (status !== 'paid') return []
    if (reversals.some((one) => one.undecided)) return ['win', 'lose']
    return reversals.some((one) => one.state === 'gone') ? [] : ['refund', 'dispute']
  }

  /**
   * Makes something happen and returns the webhook request that a real
   * provider would send now.
   */
  async act(id: string, action: MockAction) {
    if (['finish', 'check', 'block'].includes(action)) {
      const status = action === 'finish' ? 'ready' : action === 'check' ? 'checking' : 'incomplete'
      await this.#save(id, { status })
      return this.webhook({ kind: 'account', accountId: id })
    }
    const checkout = await this.read('checkout', id)
    await this.#save(id, happened(checkout, action))
    return this.webhook({
      kind: 'payment',
      reference: checkout.reference,
      sessionId: id,
      paymentId: id,
    })
  }

  webhook(about: PaymentEvent['about'], id: string = randomUUID()) {
    const body = JSON.stringify({ id, about })
    const timestamp = Math.floor(Date.now() / 1000)
    return {
      body,
      headers: { 'mock-signature': `t=${timestamp},v1=${sign(body, this.#secret, timestamp)}` },
    }
  }

  async read<K extends keyof Objects>(kind: K, id: string): Promise<Objects[K]> {
    const row = await db.from('payment_mock_objects').where({ id, kind }).first()
    if (!row) throw new PaymentProviderError(`mock: no such ${kind}`, true)
    return row.state
  }

  async #create<K extends keyof Objects>(kind: K, id: string, state: Objects[K]) {
    await db.rawQuery(
      'INSERT INTO payment_mock_objects (id, kind, state) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      [id, kind, JSON.stringify(state)]
    )
  }

  async #save(id: string, state: object) {
    await db
      .from('payment_mock_objects')
      .where('id', id)
      .update({ state: JSON.stringify(state) })
  }
}

function checkoutUrl(sessionId: string) {
  return `/payments/mock/checkout/${sessionId}`
}

function happened(checkout: Checkout, action: MockAction): Checkout {
  const { amount, reversals } = checkout
  switch (action) {
    case 'pay':
    case 'settle':
      return { ...checkout, status: 'paid' }
    case 'pay_slowly':
      return { ...checkout, status: 'processing' }
    case 'bounce':
      return { ...checkout, status: 'failed' }
    case 'expire':
      return { ...checkout, status: 'expired' }
    case 'refund':
      return {
        ...checkout,
        reversals: [
          ...reversals,
          { id: randomUUID(), kind: 'refund', state: 'gone', amount, undecided: false },
        ],
      }
    case 'dispute':
      return {
        ...checkout,
        reversals: [
          ...reversals,
          { id: randomUUID(), kind: 'dispute', state: 'held', amount, undecided: true },
        ],
      }
    default:
      return {
        ...checkout,
        reversals: reversals.map((one) =>
          one.undecided
            ? { ...one, state: action === 'win' ? 'none' : 'gone', undecided: false }
            : one
        ),
      }
  }
}
