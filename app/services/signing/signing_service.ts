import { randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import Offer from '#models/offer'
import OfferSigning from '#models/offer_signing'
import User from '#models/user'
import { ANSWER_REFUSALS, SIGNING_TYPED, describeTerms } from '#domain/offer'
import { formatCalendarDate } from '#domain/availability'
import { inBackground } from '#services/identity/background'
import { absoluteUrl } from '#services/links'
import { OfferRefused, acceptOffer, readRecord, stateOf } from '#services/offer_service'
import { SigningProviderError, type SigningProvider } from '#services/signing/provider'
import { signingProviderNamed } from '#services/signing/registry'

/**
 * Offers that are signed at an outside provider. What counts is still our
 * own row: a signature becomes a yes only through acceptOffer, under the
 * same lock and the same rules as a name typed here.
 */

const UNAVAILABLE = 'This offer cannot be signed at the moment. Please try again later.'

/** Signings that one round of the scheduler asks the provider about. */
const REFRESHED_AT_ONCE = 50

function providerOf(offer: Offer): SigningProvider {
  const provider = offer.signing === SIGNING_TYPED ? null : signingProviderNamed(offer.signing!)
  if (!provider) throw new OfferRefused(UNAVAILABLE)
  return provider
}

/**
 * Where the candidate signs, or null when that is done already. Pressing the
 * button twice leads to the same session.
 */
export async function startSigning(offer: Offer, user: User): Promise<string | null> {
  const provider = providerOf(offer)
  const state = stateOf(offer, offer.application)
  if (state === 'accepted') return null
  if (state !== 'open') throw new OfferRefused(ANSWER_REFUSALS[state])
  if (!user.isVerified) throw new OfferRefused('Please confirm your email address first.')

  const signing = await openSigning(offer, provider)
  if (signing.sessionId) {
    const session = await provider.readSession(signing.sessionId)
    if (session.status === 'signed') {
      await settle(signing, provider)
      return null
    }
    if (session.url) return session.url
    // Refused or run out there. The offer is open here, so they may think again.
    signing.merge({ reference: randomUUID(), sessionId: null, status: 'pending' })
    await signing.save()
  }

  const record = readRecord(offer)
  const session = await provider.createSession({
    reference: signing.reference,
    title: `Offer: ${record.terms.role}, ${record.company}`,
    html: documentOf(offer),
    recordHash: offer.recordHash!,
    signer: { name: offer.application.candidateName, email: user.email },
    returnUrl: absoluteUrl(`/offers/${offer.id}/signed`),
    expiresAt: offer.expiresAt!.toJSDate(),
  })
  signing.sessionId = session.sessionId
  await signing.save()
  return session.url
}

/** The row of this offer, one for all clicks. */
async function openSigning(offer: Offer, provider: SigningProvider) {
  await db.rawQuery(
    `INSERT INTO offer_signings (offer_id, provider, reference, status, created_at)
     VALUES (?, ?, ?, 'pending', now()) ON CONFLICT (offer_id) DO NOTHING`,
    [offer.id, provider.name, randomUUID()]
  )
  return OfferSigning.findByOrFail('offerId', offer.id)
}

/** The offer on one page without anything around it, for the provider to show. */
function documentOf(offer: Offer) {
  const record = readRecord(offer)
  const escape = (text: string) => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
  const rows = [
    ...describeTerms(record.terms),
    { label: 'Can be accepted until', value: formatCalendarDate(record.terms.validUntil) },
  ].map(({ label, value }) => `<tr><th>${escape(label)}</th><td>${escape(value)}</td></tr>`)
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${escape(record.terms.role)}</title></head>
<body>
<h1>Offer from ${escape(record.company)} to ${escape(record.candidate)}</h1>
<table>${rows.join('')}</table>
${record.html}
<p>${escape(record.statement)}</p>
<p>SHA-256 of the record: ${offer.recordHash}</p>
</body>
</html>`
}

/** Checks the event and answers; what the provider has to be asked comes after. */
export async function receiveSigningWebhook(
  provider: SigningProvider,
  rawBody: string,
  headers: IncomingHttpHeaders
) {
  const event = provider.parseWebhook(rawBody, headers)
  if (!event) return
  const signing = await OfferSigning.query()
    .where('provider', provider.name)
    .where('session_id', event.sessionId)
    .first()
  if (signing) inBackground('settle a signature', () => settle(signing, provider))
}

/** For the page the provider sends people back to: the webhook may be late. */
export async function settleSigningOf(offer: Offer) {
  const signing = await OfferSigning.findBy('offerId', offer.id)
  if (signing?.sessionId) await settle(signing, providerOf(offer))
}

/**
 * Brings what the provider says over here. Can run any number of times, at
 * the same time too. A signature that comes after the offer has ended is
 * noted as late and changes nothing else.
 */
async function settle(signing: OfferSigning, provider: SigningProvider) {
  if (signing.status === 'signed') return
  const session = await provider.readSession(signing.sessionId!)
  if (session.status === 'pending') return
  if (session.status === 'refused') return mark(signing, 'refused')

  const offer = await Offer.query()
    .where('id', signing.offerId)
    .preload('application')
    .firstOrFail()
  const user = await User.find(offer.application.candidateId ?? 0)
  if (!user) return
  if (!session.signedName || session.recordHash !== offer.recordHash) {
    throw new SigningProviderError(`${provider.name}: signed something else than offer ${offer.id}`)
  }
  try {
    await acceptOffer(offer, user, {
      name: session.signedName.slice(0, 160),
      hash: session.recordHash,
      method: provider.name,
    })
  } catch (error) {
    if (!(error instanceof OfferRefused)) throw error
    const now = await Offer.findOrFail(offer.id)
    logger.warn({ offer: offer.id, status: now.status }, 'a signature came too late')
    // On hold it can still count, once a moderator is done.
    if (now.status !== 'sent' || now.expiresAt!.toJSDate() <= new Date())
      await mark(signing, 'late')
    return
  }
  await mark(signing, 'signed')
}

async function mark(signing: OfferSigning, status: OfferSigning['status']) {
  await OfferSigning.query()
    .where('id', signing.id)
    .where('session_id', signing.sessionId!)
    .whereNot('status', 'signed')
    .update({ status, updated_at: new Date() })
}

export type SigningSessions = Array<{ provider: string; sessionId: string }>

export async function cancelSessions(sessions: SigningSessions) {
  for (const { provider, sessionId } of sessions) {
    await signingProviderNamed(provider)?.cancelSession(sessionId)
  }
}

/**
 * One round of the scheduler. Asks about offers that are still open, in case
 * a webhook was lost, and ends the sessions of those that are not: nobody
 * should be able to sign there any more.
 */
export async function refreshSignings() {
  const pending = await OfferSigning.query()
    .where('status', 'pending')
    .whereNotNull('session_id')
    .preload('offer')
    .orderByRaw('updated_at ASC NULLS FIRST, id ASC')
    .limit(REFRESHED_AT_ONCE)
  for (const signing of pending) {
    // Goes to the end of the line, so that the others get their turn.
    await OfferSigning.query().where('id', signing.id).update({ updated_at: new Date() })
    const provider = signingProviderNamed(signing.provider)
    if (!provider) continue
    try {
      if (['sent', 'accepted'].includes(signing.offer.status)) await settle(signing, provider)
      else {
        await provider.cancelSession(signing.sessionId!)
        await mark(signing, 'refused')
      }
    } catch (error) {
      logger.error({ err: error, signing: signing.id }, 'could not refresh a signature')
    }
  }
}
