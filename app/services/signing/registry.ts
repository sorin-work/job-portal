import app from '@adonisjs/core/services/app'
import env from '#start/env'
import { SIGNING_TYPED } from '#domain/offer'
import MockSigning from '#services/signing/mock'
import type { SigningProvider } from '#services/signing/provider'

/**
 * Every signing provider the app knows, by the name that goes into
 * SIGNING_PROVIDER. Only the one for development so far; a real one is its
 * own file and one line here.
 */
const PROVIDERS: Record<string, () => SigningProvider> = {
  mock: () => new MockSigning({ secret: `signing-mock:${env.get('APP_KEY')}` }),
}

/**
 * The provider the environment asks for, or null when offers are accepted
 * here. Throws when the configuration cannot work; start/routes calls it at
 * boot, so that shows at the start and not at the first offer.
 */
export function signingFromConfig(config: {
  name: string | undefined
  inProduction: boolean
}): SigningProvider | null {
  if (!config.name) return null
  if (!Object.hasOwn(PROVIDERS, config.name)) {
    throw new Error(
      `SIGNING_PROVIDER is "${config.name}"; known are ${Object.keys(PROVIDERS).join(', ')}.`
    )
  }
  if (config.name === 'mock' && config.inProduction) {
    throw new Error('SIGNING_PROVIDER=mock is for development: nobody signs anything there.')
  }
  return PROVIDERS[config.name]()
}

let current: SigningProvider | null | undefined

/** The provider new offers are sent with, or null: then the candidate types their name here. */
export function signingProvider() {
  if (current === undefined) {
    current = signingFromConfig({
      name: env.get('SIGNING_PROVIDER'),
      inProduction: app.inProduction,
    })
  }
  return current
}

/** How offers are signed that are sent now. */
export function signingMethod() {
  return signingProvider()?.name ?? SIGNING_TYPED
}

/** The provider an offer was sent with; null when it is not set up any more. */
export function signingProviderNamed(name: string): SigningProvider | null {
  const active = signingProvider()
  return active?.name === name ? active : null
}

/** Uses another provider until the returned function is called. For tests. */
export function swapSigningProvider(provider: SigningProvider | null) {
  const before = current
  current = provider
  return () => {
    current = before
  }
}
