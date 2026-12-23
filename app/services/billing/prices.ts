import logger from '@adonisjs/core/services/logger'
import { priceText } from '#domain/plans'
import type { BillingProvider } from '#services/billing/provider'

/**
 * What a plan costs, in the provider's words. Our own settings have only the
 * id of a price, so the page cannot say another amount than the bill. When the
 * provider does not answer the page says nothing about it.
 */

const KEEP_MS = 10 * 60_000
const KEEP_FAILURE_MS = 60_000

const known = new Map<string, { text: string | null; until: number }>()

export async function priceTextOf(provider: BillingProvider, price: string) {
  const key = `${provider.name}:${provider.test}:${price}`
  const found = known.get(key)
  if (found && found.until > Date.now()) return found.text
  let text: string | null = null
  let keep = KEEP_MS
  try {
    text = priceText(await provider.readPrice(price))
  } catch (error) {
    logger.warn({ err: error, price }, 'could not ask what a plan costs')
    keep = KEEP_FAILURE_MS
  }
  known.set(key, { text, until: Date.now() + keep })
  return text
}

/** For tests. */
export function forgetPrices() {
  known.clear()
}
