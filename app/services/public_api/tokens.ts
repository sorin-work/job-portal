import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ApiToken from '#models/api_token'
import type Company from '#models/company'
import type User from '#models/user'
import {
  API_TOKENS_MAX,
  HANDLE_LENGTH,
  SECRET_LENGTH,
  TOKEN_PREFIX,
  handleOf,
  tokenState,
  type ApiScope,
  type TokenState,
} from '#domain/public_api'
import { peopleOf } from '#services/company_people'

/**
 * A company's tokens for the public API. One looks like this:
 *
 *   jobportal_ + 12 characters that find it + 40 that prove it
 *
 * Only a hash is stored. It is a plain SHA-256: the secret has 238 random
 * bits, so there is nothing to guess that a slow hash would protect.
 */

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

function randomText(length: number) {
  return Array.from({ length }, () => LETTERS[randomInt(LETTERS.length)]).join('')
}

const hashOf = (token: string) => createHash('sha256').update(token).digest()

/** Compared with when there is no such token, so that this takes as long. */
const NOBODY = hashOf('nobody')

export class TooManyTokens extends Error {}

/** The token goes to the owner now and is nowhere afterwards. */
export async function issueToken(
  company: Company,
  maker: User,
  data: { name: string; scopes: ApiScope[]; expiresAt: Date | null }
) {
  const handle = randomText(HANDLE_LENGTH)
  const token = TOKEN_PREFIX + handle + randomText(SECRET_LENGTH)
  const row = await db.transaction(async (trx) => {
    // One at a time, or two clicks could go over the limit.
    await trx.from('companies').where('id', company.id).forUpdate().select('id')
    const tokens = await tokensOf(company.id, trx)
    const active = tokens.filter(({ state }) => state === 'active')
    if (active.length >= API_TOKENS_MAX) {
      throw new TooManyTokens(`There can be ${API_TOKENS_MAX} tokens. Revoke one first.`)
    }
    return ApiToken.create(
      {
        companyId: company.id,
        createdById: maker.id,
        name: data.name,
        scopes: data.scopes,
        expiresAt: data.expiresAt && DateTime.fromJSDate(data.expiresAt),
        handle,
        tokenHash: hashOf(token).toString('hex'),
      },
      { client: trx }
    )
  })
  return { token, row }
}

function stateOf(token: ApiToken, owners: Set<number>): TokenState {
  return tokenState({
    revokedAt: token.revokedAt?.toJSDate() ?? null,
    expiresAt: token.expiresAt?.toJSDate() ?? null,
    makerIsOwner: token.createdById !== null && owners.has(token.createdById),
  })
}

async function ownersOf(companyId: number, trx?: TransactionClientContract) {
  const people = await peopleOf(companyId, trx)
  return new Set(people.filter(({ role }) => role === 'owner').map(({ id }) => id))
}

/** For the owners' page, the newest first. */
export async function tokensOf(companyId: number, trx?: TransactionClientContract) {
  const rows = await ApiToken.query(trx ? { client: trx } : undefined)
    .where('company_id', companyId)
    .preload('createdBy')
    .orderBy('id', 'desc')
  const owners = await ownersOf(companyId, trx)
  return rows.map((row) => ({ row, state: stateOf(row, owners) }))
}

/** The row of a token, whatever its state, or null when it is not one of ours. */
export async function findToken(token: string): Promise<ApiToken | null> {
  const handle = handleOf(token)
  const row = handle
    ? await ApiToken.query().where('handle', handle).preload('company').first()
    : null
  const stored = row ? Buffer.from(row.tokenHash, 'hex') : NOBODY
  return timingSafeEqual(hashOf(token), stored) ? row : null
}

/**
 * Asked at every request, so that a token stops the moment its maker is no
 * owner any more. No page that removes somebody has to remember that.
 */
export async function currentState(token: ApiToken): Promise<TokenState> {
  return stateOf(token, await ownersOf(token.companyId))
}

/** To the minute: a busy program would otherwise write a row per request. */
export async function noteUse(token: ApiToken) {
  const now = DateTime.now()
  if (token.lastUsedAt && token.lastUsedAt > now.minus({ minutes: 1 })) return
  await ApiToken.query().where('id', token.id).update({ last_used_at: now.toJSDate() })
}
