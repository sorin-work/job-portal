import app from '@adonisjs/core/services/app'
import env from '#start/env'
import type { IdentityProvider } from '#services/identity/provider'
import MockIdentity from '#services/identity/mock'
import PersonaIdentity from '#services/identity/persona'
import StripeIdentity from '#services/identity/stripe'

/**
 * Every provider the app knows, by the name that goes into
 * IDENTITY_PROVIDER. A new one is its own file and one line here.
 */
const PROVIDERS: Record<string, () => IdentityProvider> = {
  stripe: () =>
    new StripeIdentity({
      secretKey: required('STRIPE_SECRET_KEY'),
      webhookSecret: required('STRIPE_IDENTITY_WEBHOOK_SECRET'),
    }),
  persona: () =>
    new PersonaIdentity({
      apiKey: required('PERSONA_API_KEY'),
      templateId: required('PERSONA_TEMPLATE_ID'),
      webhookSecret: required('PERSONA_WEBHOOK_SECRET'),
      completedIsVerified: env.get('PERSONA_COMPLETED_IS_VERIFIED') ?? false,
    }),
  mock: () => new MockIdentity({ secret: `identity-mock:${env.get('APP_KEY')}` }),
}

function required(
  name:
    | 'STRIPE_SECRET_KEY'
    | 'STRIPE_IDENTITY_WEBHOOK_SECRET'
    | 'PERSONA_API_KEY'
    | 'PERSONA_TEMPLATE_ID'
    | 'PERSONA_WEBHOOK_SECRET'
) {
  const value = env.get(name)
  if (!value) throw new Error(`IDENTITY_PROVIDER needs ${name} to be set as well.`)
  return value
}

/**
 * Builds the provider the environment asks for, or null when identity
 * checks are off. Throws when the configuration cannot work; start/routes
 * calls it at boot, so that shows at the start and not at the first click.
 */
export function providerFromConfig(config: {
  name: string | undefined
  inProduction: boolean
  mockAllowed: boolean
}): IdentityProvider | null {
  if (!config.name) return null
  if (!Object.hasOwn(PROVIDERS, config.name)) {
    throw new Error(
      `IDENTITY_PROVIDER is "${config.name}"; known are ${Object.keys(PROVIDERS).join(', ')}.`
    )
  }
  if (config.name === 'mock' && config.inProduction && !config.mockAllowed) {
    throw new Error(
      'IDENTITY_PROVIDER=mock confirms anyone at the click of a button. ' +
        'Set IDENTITY_MOCK_IN_PRODUCTION=true if this really is only a demo.'
    )
  }
  return PROVIDERS[config.name]()
}

let current: IdentityProvider | null | undefined

/**
 * The provider in use, or null: then nothing about identity checks shows
 * anywhere.
 */
export function identityProvider() {
  if (current === undefined) {
    current = providerFromConfig({
      name: env.get('IDENTITY_PROVIDER'),
      inProduction: app.inProduction,
      mockAllowed: env.get('IDENTITY_MOCK_IN_PRODUCTION') ?? false,
    })
  }
  return current
}

/**
 * The provider a stored check was made with. Usually the one in use, but
 * after a change of provider the old sessions still have to be deleted
 * there, which works as long as its keys are still set.
 */
export function providerNamed(name: string): IdentityProvider | null {
  const active = identityProvider()
  if (active?.name === name) return active
  if (!Object.hasOwn(PROVIDERS, name)) return null
  try {
    return PROVIDERS[name]()
  } catch {
    return null
  }
}

/**
 * Uses another provider until the returned function is called. For tests.
 */
export function swapIdentityProvider(provider: IdentityProvider | null) {
  const before = current
  current = provider
  return () => {
    current = before
  }
}
