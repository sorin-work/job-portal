import { randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import db from '@adonisjs/lucid/services/db'
import { isLive, isUnpaid, type SubscriptionState } from '#domain/plans'
import { checkSignature, sign } from '#services/identity/signature'
import { PaymentProviderError } from '#services/payments/provider'
import type {
  BillingEvent,
  BillingProvider,
  CheckoutPage,
  CustomerState,
} from '#services/billing/provider'

/** Dates are text in JSON. */
type Stored = Omit<SubscriptionState, 'periodEndsAt' | 'endsAt' | 'createdAt'> & {
  periodEndsAt: string
  endsAt: string | null
  createdAt: string
}
type Customer = { name: string; gone: boolean; subscriptions: Stored[] }
type Checkout = { customerId: string; price: string; status: CheckoutPage['status'] }
type Objects = { customer: Customer; checkout: Checkout }

/** What the buttons on the mock's own pages do. */
export const MOCK_BILLING_ACTIONS = {
  pay: 'Pay',
  pay_later: 'Pay by bank debit, which is not certain yet',
  expire: 'Let the page expire',
  confirm: 'The first payment arrives',
  renew: 'The next month is paid',
  fail: 'The next payment fails',
  settle: 'The missing payment arrives',
  give_up: 'Stop trying to collect the payment',
  cancel: 'Cancel at the end of the time that is paid for',
  keep: 'Keep the plan after all',
  pause: 'Pause the plan',
  resume: 'Let the plan go on',
  end: 'End the plan now',
  delete: 'Delete the customer at the provider',
} as const
export type MockBillingAction = keyof typeof MOCK_BILLING_ACTIONS

const MONTH = 30 * 24 * 60 * 60 * 1000

/**
 * A provider for development and tests that charges nobody. Its "hosted
 * pages" are pages of this app with a button per thing that can happen, and
 * pressing one sends an event through the same signed webhook as a real
 * provider would. What happened is kept in a table of its own, because the
 * worker that reads it is another process than the one that shows the buttons.
 */
export default class MockBilling implements BillingProvider {
  readonly name = 'mock'
  readonly label = 'the test provider'
  readonly test = true

  #secret: string

  constructor(options: { secret: string }) {
    this.#secret = options.secret
  }

  async createCustomer({ reference, name }: { reference: string; name: string }) {
    const customerId = `mock_customer_${reference}`
    await this.#create('customer', customerId, { name, gone: false, subscriptions: [] })
    return { customerId }
  }

  async readCustomer(customerId: string): Promise<CustomerState> {
    const { gone, subscriptions } = await this.read('customer', customerId)
    if (gone) return { gone, subscriptions: [] }
    return {
      gone,
      subscriptions: subscriptions.map((one) => ({
        ...one,
        periodEndsAt: new Date(one.periodEndsAt),
        endsAt: one.endsAt ? new Date(one.endsAt) : null,
        createdAt: new Date(one.createdAt),
      })),
    }
  }

  async closeCustomer(customerId: string) {
    const customer = await this.read('customer', customerId)
    await this.#save(customerId, happened(customer, 'delete'))
  }

  async createCheckout(options: Parameters<BillingProvider['createCheckout']>[0]) {
    const { reference, customerId, price } = options
    const id = `mock_checkout_${reference}`
    await this.#create('checkout', id, { customerId, price, status: 'open' })
    return { id, ...(await this.readCheckout(id)) }
  }

  async readCheckout(id: string): Promise<CheckoutPage> {
    const { status } = await this.read('checkout', id)
    return { status, url: status === 'open' ? `/billing/mock/checkout/${id}` : null }
  }

  async closeCheckout(id: string) {
    const checkout = await this.read('checkout', id)
    if (checkout.status === 'complete') throw new PaymentProviderError('mock: too late', true)
    await this.#save(id, { ...checkout, status: 'expired' })
  }

  async portalUrl({ customerId }: { customerId: string }) {
    return `/billing/mock/customer/${customerId}`
  }

  /** It would have to make one up. */
  async readPrice() {
    return null
  }

  parseWebhook(rawBody: string, headers: IncomingHttpHeaders): BillingEvent {
    checkSignature(rawBody, headers['mock-signature'] as string | undefined, this.#secret)
    return JSON.parse(rawBody)
  }

  /** Which buttons make sense now. */
  actionsFor<K extends keyof Objects>(kind: K, state: Objects[K]): MockBillingAction[] {
    if (kind === 'checkout') {
      return (state as Checkout).status === 'open' ? ['pay', 'pay_later', 'expire'] : []
    }
    const { gone, subscriptions } = state as Customer
    if (gone) return []
    const live = subscriptions.find(({ status }) => isLive(status))
    if (!live) return ['delete']
    const always: MockBillingAction[] = ['end', 'delete']
    if (live.status === 'incomplete') return ['confirm', ...always]
    if (live.status === 'paused') return ['resume', ...always]
    if (live.status === 'past_due') return ['settle', 'give_up', ...always]
    if (live.status === 'unpaid') return ['settle', ...always]
    return ['renew', 'fail', live.endsAt ? 'keep' : 'cancel', 'pause', ...always]
  }

  /**
   * Makes something happen and returns the webhook request that a real
   * provider would send now.
   */
  async act(id: string, action: MockBillingAction) {
    if (action === 'pay' || action === 'pay_later' || action === 'expire') {
      const checkout = await this.read('checkout', id)
      const { customerId, price } = checkout
      await this.#save(id, { ...checkout, status: action === 'expire' ? 'expired' : 'complete' })
      if (action !== 'expire') {
        const customer = await this.read('customer', customerId)
        await this.#save(customerId, {
          ...customer,
          subscriptions: [
            ...customer.subscriptions,
            {
              id: `mock_subscription_${id}`,
              status: action === 'pay' ? 'active' : 'incomplete',
              price,
              periodEndsAt: new Date(Date.now() + MONTH).toISOString(),
              endsAt: null,
              createdAt: new Date().toISOString(),
            },
          ],
        })
      }
      return this.webhook(customerId)
    }
    await this.#save(id, happened(await this.read('customer', id), action))
    return this.webhook(id)
  }

  /** Changes the plan, as one can in the portal of a real provider. */
  async changePrice(customerId: string, price: string) {
    const customer = await this.read('customer', customerId)
    await this.#save(
      customerId,
      changed(customer, () => ({ price }))
    )
    return this.webhook(customerId)
  }

  webhook(customerId: string, id: string = randomUUID()) {
    const body = JSON.stringify({ id, customerId })
    const timestamp = Math.floor(Date.now() / 1000)
    return {
      body,
      headers: { 'mock-signature': `t=${timestamp},v1=${sign(body, this.#secret, timestamp)}` },
    }
  }

  async read<K extends keyof Objects>(kind: K, id: string): Promise<Objects[K]> {
    const row = await db.from('billing_mock_objects').where({ id, kind }).first()
    if (!row) throw new PaymentProviderError(`mock: no such ${kind}`, true)
    return row.state
  }

  async #create<K extends keyof Objects>(kind: K, id: string, state: Objects[K]) {
    await db.rawQuery(
      'INSERT INTO billing_mock_objects (id, kind, state) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      [id, kind, JSON.stringify(state)]
    )
  }

  async #save(id: string, state: object) {
    await db
      .from('billing_mock_objects')
      .where('id', id)
      .update({ state: JSON.stringify(state) })
  }
}

/** Changes the subscriptions that have not ended. */
function changed(customer: Customer, change: (one: Stored) => Partial<Stored>): Customer {
  return {
    ...customer,
    subscriptions: customer.subscriptions.map((one) =>
      isLive(one.status) ? { ...one, ...change(one) } : one
    ),
  }
}

function happened(customer: Customer, action: MockBillingAction): Customer {
  const later = (date: string) => new Date(new Date(date).getTime() + MONTH).toISOString()
  switch (action) {
    case 'confirm':
    case 'settle':
    case 'resume':
      return changed(customer, () => ({ status: 'active' }))
    case 'renew':
      return changed(customer, (one) =>
        // Cancelled before: then this is where it ends.
        one.endsAt ? { status: 'canceled' } : { periodEndsAt: later(one.periodEndsAt) }
      )
    case 'fail':
      return changed(customer, () => ({ status: 'past_due' }))
    case 'give_up':
      return changed(customer, (one) => (isUnpaid(one.status) ? { status: 'unpaid' } : {}))
    case 'cancel':
      return changed(customer, (one) => ({ endsAt: one.periodEndsAt }))
    case 'keep':
      return changed(customer, () => ({ endsAt: null }))
    case 'pause':
      return changed(customer, () => ({ status: 'paused' }))
    case 'delete':
      return { ...changed(customer, () => ({ status: 'canceled' })), gone: true }
    default:
      return changed(customer, () => ({ status: 'canceled' }))
  }
}
