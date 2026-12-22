import { createHmac, timingSafeEqual } from 'node:crypto'
import { WebhookRejected } from '#services/identity/provider'

/**
 * Stripe's own libraries allow five minutes between signing and arrival.
 */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60

export function sign(rawBody: string, secret: string, timestamp: number) {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')
}

/**
 * Checks a header of the form `t=<seconds>,v1=<hex>,v1=<hex>,...`: one v1
 * entry has to be the HMAC-SHA256 of "<t>.<raw body>", and t has to be
 * recent. There are several v1 entries while a secret is being replaced;
 * entries we do not know are skipped, never trusted.
 */
export function checkSignature(
  rawBody: string,
  header: string | undefined,
  secret: string,
  now = Date.now()
) {
  let timestamp: number | null = null
  const signatures: string[] = []
  for (const entry of (header ?? '').split(',')) {
    const at = entry.indexOf('=')
    const key = entry.slice(0, at).trim()
    const value = entry.slice(at + 1).trim()
    if (key === 't' && /^\d{1,12}$/.test(value)) timestamp = Number(value)
    if (key === 'v1') signatures.push(value)
  }
  if (timestamp === null || signatures.length === 0) {
    throw new WebhookRejected('no usable signature header')
  }

  const expected = Buffer.from(sign(rawBody, secret, timestamp))
  const genuine = signatures.some((signature) => {
    const given = Buffer.from(signature)
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
  if (!genuine) throw new WebhookRejected('the signature does not match')
  if (Math.abs(now / 1000 - timestamp) > SIGNATURE_TOLERANCE_SECONDS) {
    throw new WebhookRejected('the signature is too old')
  }
}
