import app from '@adonisjs/core/services/app'
import env from '#start/env'
import file from '#config/plans'
import type { Plans } from '#domain/plans'
import type { BillingProvider } from '#services/billing/provider'
import MockBilling from '#services/billing/mock'
import StripeBilling from '#services/billing/stripe'
import { isLiveKey } from '#services/stripe_client'

type Config = {
  name: string | undefined
  inProduction: boolean
  mockAllowed: boolean
  secretKey?: string
  webhookSecret?: string
  plans: Plans
  /** How companies pay contractors, which must not get mixed up with this. */
  payments: {
    name?: string
    secretKey?: string
    webhookSecret?: string
    accountsWebhookSecret?: string
  }
}

export type Billing = { provider: BillingProvider; plans: Plans }

/**
 * Builds what the environment asks for, or null when there are no plans and
 * nobody has a limit. Throws when the configuration cannot work; start/routes
 * calls it at boot, so that shows at the start and not at the first payment.
 */
export function billingFromConfig(config: Config): Billing | null {
  const { name, plans, payments } = config
  if (!name) return null
  if (name !== 'stripe' && name !== 'mock') {
    throw new Error(`BILLING_PROVIDER is "${name}"; known are stripe, mock.`)
  }
  if (name === 'mock') {
    if (config.inProduction && !config.mockAllowed) {
      throw new Error(
        'BILLING_PROVIDER=mock gives plans away at the click of a button. ' +
          'Set BILLING_MOCK_IN_PRODUCTION=true if this really is only a demo.'
      )
    }
    return {
      provider: new MockBilling({ secret: `billing-mock:${env.get('APP_KEY')}` }),
      // The real ones mean nothing to it, and none are needed.
      plans: {
        ...plans,
        paid: plans.paid.map((plan) => ({ ...plan, prices: [`mock_price_${plan.key}`] })),
      },
    }
  }

  const required = (variable: string, value: string | undefined) => {
    if (!value) throw new Error(`BILLING_PROVIDER=stripe needs ${variable} to be set as well.`)
    return value
  }
  const secretKey = required('STRIPE_BILLING_SECRET_KEY', config.secretKey)
  const webhookSecret = required('STRIPE_BILLING_WEBHOOK_SECRET', config.webhookSecret)
  const prices = plans.paid.flatMap((plan) => plan.prices)
  if (!prices.length) {
    throw new Error(
      'BILLING_PROVIDER=stripe needs the price of at least one plan, like STRIPE_BILLING_PRICE_STANDARD.'
    )
  }
  const odd = prices.find((price) => !/^price_\w+$/.test(price))
  if (odd) throw new Error(`"${odd}" is no id of a price at Stripe; those start with price_.`)

  // Each address for webhooks has a secret of its own, and a key that may do
  // both would put the contractors' money within reach of this part.
  if (secretKey === payments.secretKey) {
    throw new Error('STRIPE_BILLING_SECRET_KEY and STRIPE_PAYMENTS_SECRET_KEY have to differ.')
  }
  if ([payments.webhookSecret, payments.accountsWebhookSecret].includes(webhookSecret)) {
    throw new Error('STRIPE_BILLING_WEBHOOK_SECRET is the one of another webhook.')
  }
  const provider = new StripeBilling({ secretKey, webhookSecret })
  if (provider.test && payments.name === 'stripe' && isLiveKey(payments.secretKey ?? '')) {
    throw new Error(
      'STRIPE_BILLING_SECRET_KEY is a test key, and invoices are paid with real money. With it anybody could get a plan for nothing.'
    )
  }
  return { provider, plans }
}

let current: Billing | null | undefined

/** The provider and the plans in use, or null: then there are none and no limits. */
export function billing(): Billing | null {
  if (current === undefined) {
    current = billingFromConfig({
      name: env.get('BILLING_PROVIDER'),
      inProduction: app.inProduction,
      mockAllowed: env.get('BILLING_MOCK_IN_PRODUCTION') ?? false,
      secretKey: env.get('STRIPE_BILLING_SECRET_KEY'),
      webhookSecret: env.get('STRIPE_BILLING_WEBHOOK_SECRET'),
      plans: file,
      payments: {
        name: env.get('PAYMENTS_PROVIDER'),
        secretKey: env.get('STRIPE_PAYMENTS_SECRET_KEY'),
        webhookSecret: env.get('STRIPE_PAYMENTS_WEBHOOK_SECRET'),
        accountsWebhookSecret: env.get('STRIPE_ACCOUNTS_WEBHOOK_SECRET'),
      },
    })
  }
  return current
}

/** Uses something else until the returned function is called. For tests. */
export function swapBilling(other: Billing | null) {
  const before = current
  current = other
  return () => {
    current = before
  }
}
