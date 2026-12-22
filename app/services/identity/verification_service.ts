import { randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type User from '#models/user'
import IdentityVerification from '#models/identity_verification'
import {
  OPEN_IDENTITY_STATUSES,
  compareNames,
  nextIdentityStatus,
  sameName,
  type IdentityBadge,
} from '#domain/identity'
import {
  IdentityProviderError,
  type IdentityProvider,
  type SessionState,
} from '#services/identity/provider'
import { identityProvider, providerNamed } from '#services/identity/registry'
import { inBackground } from '#services/identity/background'
import { absoluteUrl } from '#services/links'

/**
 * Starts a check, or continues the one the candidate left unfinished: a
 * provider's session can be used again after a failed attempt, and a second
 * one would cost money. Returns the address of the provider's page, or null
 * when there is nothing to do there because the check is done or being
 * worked on.
 */
export async function startVerification(
  user: User,
  provider: IdentityProvider
): Promise<string | null> {
  // Twice at most: a session that turns out to be cancelled makes room for
  // a new one.
  for (let round = 0; round < 2; round++) {
    const check = await openCheck(user, provider)
    if (!check) return null
    if (!check.providerSessionId) return createSession(check, provider)

    const state = await provider.readSession(check.providerSessionId)
    const recorded = await record(check.id, state, 'provider')
    const url =
      state.url ??
      (state.status === 'pending' ? await provider.resumeSession?.(check.providerSessionId) : null)
    if (url) {
      await IdentityVerification.query()
        .where('id', check.id)
        .whereIn('status', [...OPEN_IDENTITY_STATUSES])
        .update({ status: 'pending', reason: null, updated_at: new Date() })
      return url
    }
    if (!recorded || ['processing', 'verified'].includes(recorded.check.status)) return null
    if (recorded.check.status === 'failed') {
      // Over for good at this provider, so the next try needs a new session.
      await IdentityVerification.query()
        .where('id', check.id)
        .where('status', 'failed')
        .update({ status: 'cancelled', reason: null, updated_at: new Date() })
    }
  }
  throw new IdentityProviderError(`${provider.name}: no usable session`)
}

/**
 * The person's unfinished check, or a new row for one. Null when a check
 * already confirmed them under their current name. The lock on the user row
 * makes a double click find the row of the first click.
 */
async function openCheck(user: User, provider: IdentityProvider) {
  return db.transaction(async (trx) => {
    await trx.from('users').where('id', user.id).forUpdate().select('id')

    const confirmed = await latestVerified(user.id, provider).useTransaction(trx).first()
    if (confirmed?.nameMatch === 'matches') return null

    const open = await IdentityVerification.query({ client: trx })
      .where('user_id', user.id)
      .whereIn('status', [...OPEN_IDENTITY_STATUSES])
      .first()
    if (open?.provider === provider.name) return open
    if (open) {
      // Begun with a provider that is not in use any more.
      open.status = 'cancelled'
      await open.save()
    }
    return IdentityVerification.create(
      { userId: user.id, provider: provider.name, reference: randomUUID(), status: 'pending' },
      { client: trx }
    )
  })
}

async function createSession(check: IdentityVerification, provider: IdentityProvider) {
  let session
  try {
    session = await provider.createSession({
      reference: check.reference,
      returnUrl: absoluteUrl('/profile/identity/return'),
    })
  } catch (error) {
    // The next try gets a new reference: Stripe repeats a failed answer for
    // the same one for a day.
    await IdentityVerification.query()
      .where('id', check.id)
      .whereNull('provider_session_id')
      .delete()
    throw error
  }
  const saved = await IdentityVerification.query()
    .where('id', check.id)
    .update({ provider_session_id: session.sessionId, updated_at: new Date() })
  if (Number(saved) === 0) {
    throw new IdentityProviderError(`${provider.name}: the check went away while it was created`)
  }
  return session.url
}

/**
 * Takes in a webhook. Only the signature check and one short transaction
 * happen before the answer; anything that needs the provider comes after.
 * Repeated, late and unknown events change nothing.
 */
export async function receiveWebhook(
  provider: IdentityProvider,
  rawBody: string,
  headers: IncomingHttpHeaders
) {
  const event = provider.parseWebhook(rawBody, headers)
  if (!event) return
  const check = await IdentityVerification.query()
    .where('provider', provider.name)
    .where('provider_session_id', event.sessionId)
    .first()
  if (!check) return

  const recorded = await record(check.id, event, 'event')
  if (recorded?.ask) inBackground('finish a check', () => refresh(check))
}

/**
 * Asks the provider about the person's unfinished check and about the last
 * finished one, whose name is then compared with the profile again.
 * Returning from the provider's page proves nothing by itself, so that ends
 * up here too.
 */
export async function refreshFor(userId: number, provider: IdentityProvider) {
  const open = await IdentityVerification.query()
    .where('user_id', userId)
    .where('provider', provider.name)
    .whereIn('status', [...OPEN_IDENTITY_STATUSES])
    .first()
  if (open) await refresh(open)
  const verified = await latestVerified(userId, provider).first()
  if (verified && verified.id !== open?.id) await refresh(verified)
}

async function refresh(check: IdentityVerification) {
  const provider = providerNamed(check.provider)
  if (!provider || !check.providerSessionId) return
  await record(check.id, await provider.readSession(check.providerSessionId), 'provider')
}

/**
 * Writes down what an event or the provider says about a check. `ask` in
 * the result means that the provider has to be asked to know the rest.
 *
 * The user row is locked first, here and wherever the name changes, so the
 * outcome of the comparison always belongs to the name the profile has. The
 * name on the document is used here and then forgotten.
 */
async function record(
  id: number,
  state: Pick<SessionState, 'status' | 'reason'> & Partial<Pick<SessionState, 'name'>>,
  source: 'event' | 'provider'
) {
  return db.transaction(async (trx) => {
    const owner = await trx
      .from('users')
      .whereIn('id', (q) => q.from('identity_verifications').where('id', id).select('user_id'))
      .forUpdate()
      .select('full_name')
      .first()
    const check = await IdentityVerification.query({ client: trx }).where('id', id).first()
    if (!owner || !check) return null

    const next = nextIdentityStatus(check.status, state.status, source)
    if (next === 'ask') return { check, ask: true }

    if (next !== 'failed') check.reason = null
    else if (state.status === 'failed') check.reason = state.reason ?? 'other'
    check.status = next
    if (next === 'verified') {
      check.verifiedAt ??= DateTime.now()
      if (source === 'provider' && state.status === 'verified') {
        if (state.name) check.nameMatch = compareNames(state.name, owner.full_name)
        else check.nameMatch ??= 'unknown'
      }
    }
    await check.save()
    return { check, ask: next === 'verified' && check.nameMatch === null }
  })
}

/**
 * Checks of the test provider count only while it is the one in use, so a
 * database that has seen both never shows a made-up badge.
 */
function latestVerified(userId: number, provider: IdentityProvider) {
  return IdentityVerification.query()
    .where('user_id', userId)
    .where('status', 'verified')
    .if(provider.name !== 'mock', (q) => q.whereNot('provider', 'mock'))
    .orderBy('verified_at', 'desc')
    .orderBy('id', 'desc')
}

/**
 * The candidate's own view: the newest check, and the badge employers see.
 */
export async function identityOf(userId: number) {
  const provider = identityProvider()
  if (!provider) return null
  const newest = await IdentityVerification.query()
    .where('user_id', userId)
    .if(provider.name !== 'mock', (q) => q.whereNot('provider', 'mock'))
    .orderBy('id', 'desc')
    .first()
  return {
    provider: provider.label,
    badge: await identityBadgeFor(userId),
    check: newest
      ? { status: newest.status, reason: newest.reason, nameMatch: newest.nameMatch }
      : null,
  }
}

export type IdentityCardData = NonNullable<Awaited<ReturnType<typeof identityOf>>>

/**
 * The badge an employer may see, or null: nothing verified, the profile
 * name changed since, or identity checks are off. The caller decides who
 * may ask; this looks at any user.
 *
 * Pass `shownName` where the page shows a name that is not the live profile
 * name. An application keeps the name it was sent with, and a check of
 * today's name says nothing about another one.
 */
export async function identityBadgeFor(
  userId: number | null,
  shownName?: string
): Promise<IdentityBadge | null> {
  const provider = identityProvider()
  if (!provider || userId === null) return null
  const check = await latestVerified(userId, provider).preload('user').first()
  if (!check?.verifiedAt) return null
  if (check.nameMatch !== 'matches' && check.nameMatch !== 'differs') return null
  const applies = shownName === undefined || sameName(shownName, check.user.fullName)
  return {
    verifiedAt: check.verifiedAt.toUTC().toISO()!,
    name: check.nameMatch === 'matches' && applies ? 'matches' : 'differs',
  }
}

/**
 * For the scheduler: finishes what a lost webhook or a provider that was
 * down left open. A check that is still not settled after a week is left to
 * the button on the profile.
 */
export async function refreshUnsettled(now = DateTime.now()) {
  if (!identityProvider()) return 0
  const checks = await IdentityVerification.query()
    .where((q) =>
      q
        .where('status', 'processing')
        .orWhere((or) => or.where('status', 'verified').whereNull('name_match'))
    )
    .where('updated_at', '<', now.minus({ minutes: 10 }).toJSDate())
    .where('updated_at', '>', now.minus({ days: 7 }).toJSDate())
    .orderBy('updated_at', 'desc')
    .limit(25)
  let asked = 0
  for (const check of checks) {
    try {
      await refresh(check)
      asked += 1
    } catch (error) {
      logger.warn({ err: error, check: check.id }, 'could not ask the identity provider')
    }
  }
  return asked
}
