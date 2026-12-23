import app from '@adonisjs/core/services/app'
import env from '#start/env'
import { CURRENCIES } from '#domain/job_options'
import { basisPointsFrom, hasHundredths } from '#domain/money'
import type { PaymentProvider } from '#services/payments/provider'
import MockPayments from '#services/payments/mock'
import StripePayments, { isLiveKey } from '#services/payments/stripe'

type Config = {
  name: string | undefined
  inProduction: boolean
  mockAllowed: boolean
  secretKey?: string
  webhookSecret?: string
  accountsWebhookSecret?: string
  currencies?: string
  /** How people's identities are checked: payouts depend on it. */
  identity: { name: string | undefined; stripeKey?: string; personaKey?: string }
}

/**
 * Builds the provider the environment asks for, or null when invoices are
 * paid outside the site. Throws when the configuration cannot work or mixes
 * real money with tests; start/routes calls it at boot, so that shows at the
 * start and not at the first payment.
 */
export function paymentsFromConfig(config: Config): PaymentProvider | null {
  if (!config.name) return null
  if (config.name !== 'stripe' && config.name !== 'mock') {
    throw new Error(`PAYMENTS_PROVIDER is "${config.name}"; known are stripe, mock.`)
  }
  if (!config.identity.name) {
    throw new Error(
      'PAYMENTS_PROVIDER needs IDENTITY_PROVIDER to be set as well: ' +
        'only people with a confirmed identity are paid out.'
    )
  }
  if (config.name === 'mock') {
    if (config.inProduction && !config.mockAllowed) {
      throw new Error(
        'PAYMENTS_PROVIDER=mock marks invoices as paid at the click of a button. ' +
          'Set PAYMENTS_MOCK_IN_PRODUCTION=true if this really is only a demo.'
      )
    }
    return new MockPayments({ secret: `payments-mock:${env.get('APP_KEY')}` })
  }

  const required = (name: string, value: string | undefined) => {
    if (!value) throw new Error(`PAYMENTS_PROVIDER=stripe needs ${name} to be set as well.`)
    return value
  }
  const provider = new StripePayments({
    secretKey: required('STRIPE_PAYMENTS_SECRET_KEY', config.secretKey),
    webhookSecret: required('STRIPE_PAYMENTS_WEBHOOK_SECRET', config.webhookSecret),
    accountsWebhookSecret: config.accountsWebhookSecret || undefined,
    currencies: currenciesFrom(required('PAYMENTS_CURRENCIES', config.currencies)),
  })
  if (provider.test !== identityInTest(config.identity)) {
    throw new Error(
      provider.test
        ? 'STRIPE_PAYMENTS_SECRET_KEY is a test key and the identity checks are real. Use both for real or both for tests.'
        : 'STRIPE_PAYMENTS_SECRET_KEY moves real money, but the identity checks are only a test.'
    )
  }
  return provider
}

function identityInTest({ name, stripeKey, personaKey }: Config['identity']) {
  if (name === 'mock') return true
  if (name === 'stripe') return !isLiveKey(stripeKey ?? '')
  return /^persona_sandbox_/.test(personaKey ?? '')
}

function currenciesFrom(list: string) {
  const codes = list
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean)
  const unknown = codes.find((code) => !(CURRENCIES as readonly string[]).includes(code))
  if (unknown || !codes.length) {
    throw new Error(
      `PAYMENTS_CURRENCIES is "${list}"; it takes one or more of ${CURRENCIES.join(', ')}, with commas.`
    )
  }
  const odd = codes.find((code) => !hasHundredths(code))
  if (odd) throw new Error(`PAYMENTS_CURRENCIES has ${odd}, which is not counted in hundredths.`)
  return codes
}

let current: PaymentProvider | null | undefined

/** The provider in use, or null: then invoices are paid outside the site. */
export function paymentProvider() {
  if (current === undefined) {
    current = paymentsFromConfig({
      name: env.get('PAYMENTS_PROVIDER'),
      inProduction: app.inProduction,
      mockAllowed: env.get('PAYMENTS_MOCK_IN_PRODUCTION') ?? false,
      secretKey: env.get('STRIPE_PAYMENTS_SECRET_KEY'),
      webhookSecret: env.get('STRIPE_PAYMENTS_WEBHOOK_SECRET'),
      accountsWebhookSecret: env.get('STRIPE_ACCOUNTS_WEBHOOK_SECRET'),
      currencies: env.get('PAYMENTS_CURRENCIES'),
      identity: {
        name: env.get('IDENTITY_PROVIDER'),
        stripeKey: env.get('STRIPE_SECRET_KEY'),
        personaKey: env.get('PERSONA_API_KEY'),
      },
    })
  }
  return current
}

/** Uses another provider until the returned function is called. For tests. */
export function swapPaymentProvider(provider: PaymentProvider | null) {
  const before = current
  current = provider
  return () => {
    current = before
  }
}

let fee: number | undefined

/** What the site adds to an invoice, in basis points. */
export function platformFee() {
  if (fee === undefined) {
    const percent = env.get('PLATFORM_FEE_PERCENT') || '0'
    const points = basisPointsFrom(percent)
    if (points === null) {
      throw new Error(
        `PLATFORM_FEE_PERCENT is "${percent}"; it takes 0 to 50 with up to two decimals, like 2.5.`
      )
    }
    fee = points
  }
  return fee
}

/** For tests. */
export function swapPlatformFee(basisPoints: number) {
  const before = fee
  fee = basisPoints
  return () => {
    fee = before
  }
}
