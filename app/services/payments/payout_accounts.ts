import { randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import Payout from '#models/payout'
import PayoutAccount from '#models/payout_account'
import type User from '#models/user'
import type { AccountStatus } from '#domain/invoices'
import { identityBadgeFor } from '#services/identity/verification_service'
import { absoluteUrl } from '#services/links'
import { queuePayout } from '#services/payments/payout_queue'
import { PaymentProviderError, type PaymentProvider } from '#services/payments/provider'

/**
 * The accounts of contractors at the payment provider. The provider asks for
 * the bank details and whatever its own checks need; all we ever learn is
 * whether the account can receive money.
 */

function accountOf(userId: number, provider: PaymentProvider) {
  return PayoutAccount.query()
    .where({ user_id: userId, provider: provider.name, test: provider.test })
    .first()
}

export type Readiness = {
  /** Checked by the identity provider, and under the name the account has now. */
  identity: boolean
  account: AccountStatus | null
  accountId: string | null
  country: string | null
  ready: boolean
}

/** Whether money can be sent to somebody. */
export async function payoutReadiness(
  userId: number | null,
  provider: PaymentProvider
): Promise<Readiness> {
  if (userId === null) {
    return { identity: false, account: null, accountId: null, country: null, ready: false }
  }
  const [badge, account] = await Promise.all([
    identityBadgeFor(userId),
    accountOf(userId, provider),
  ])
  const identity = badge?.name === 'matches'
  return {
    identity,
    account: account?.accountId ? account.status : null,
    accountId: account?.accountId ?? null,
    country: account?.country ?? null,
    ready: identity && account?.status === 'ready',
  }
}

/** Makes the account if there is none, and returns the provider's page for its details. */
export async function setUpAccount(user: User, country: string, provider: PaymentProvider) {
  const account = await db.transaction(async (trx) => {
    // A double click finds the row of the first one, and with it the same key.
    await trx.from('users').where('id', user.id).forUpdate().select('id')
    const row =
      (await PayoutAccount.query({ client: trx })
        .where({ user_id: user.id, provider: provider.name, test: provider.test })
        .first()) ??
      new PayoutAccount().merge({
        userId: user.id,
        provider: provider.name,
        test: provider.test,
        accountId: null,
      })
    if (row.accountId && row.status !== 'closed') return row
    // Another country is another request, and a closed account is replaced.
    if (!row.$isPersisted || row.status === 'closed' || row.country !== country) {
      row.merge({ reference: randomUUID(), country, accountId: null, status: 'incomplete' })
    }
    return row.useTransaction(trx).save()
  })

  if (!account.accountId) {
    try {
      const made = await provider.createAccount({
        reference: account.reference,
        email: user.email,
        country: account.country,
      })
      await PayoutAccount.query()
        .where({ id: account.id, reference: account.reference })
        .update({ account_id: made.accountId, updated_at: new Date() })
      account.accountId = made.accountId
    } catch (error) {
      if (error instanceof PaymentProviderError && error.nothingHappened) {
        await PayoutAccount.query()
          .where({ id: account.id, reference: account.reference })
          .whereNull('account_id')
          .delete()
      }
      throw error
    }
  }
  return accountPage(account.accountId, 'setup', provider)
}

export function accountPage(
  accountId: string,
  page: 'setup' | 'dashboard',
  provider: PaymentProvider
) {
  return provider.accountUrl({
    accountId,
    page,
    returnUrl: absoluteUrl('/work/payouts/return'),
    // Links work once; this one makes a new one for whoever is signed in.
    refreshUrl: absoluteUrl(`/work/payouts/open?page=${page}`),
  })
}

/**
 * Asks the provider how an account is doing. Coming back from its page proves
 * nothing, so that ends up here as well.
 */
export async function refreshAccount(account: PayoutAccount, provider: PaymentProvider) {
  if (!account.accountId || account.provider !== provider.name || account.test !== provider.test) {
    return
  }
  const { status } = await provider.readAccount(account.accountId)
  await PayoutAccount.query()
    .where('id', account.id)
    .where('account_id', account.accountId)
    .update({ status, updated_at: new Date() })
  if (status === 'ready') await queueWaiting(account.userId)
}

export async function refreshAccountOf(userId: number, provider: PaymentProvider) {
  const account = await accountOf(userId, provider)
  if (account) await refreshAccount(account, provider)
}

/** Tries again what has waited for this person. */
async function queueWaiting(userId: number) {
  const payouts = await Payout.query()
    .where('status', 'waiting')
    .whereHas('invoice', (q) => q.where('contractor_id', userId).whereNull('held_at'))
  for (const payout of payouts) await queuePayout(payout.id)
}

/** For the scheduler: accounts that are not settled, should an event have been lost. */
export async function refreshUnsettledAccounts(provider: PaymentProvider, before: Date) {
  const accounts = await PayoutAccount.query()
    .where({ provider: provider.name, test: provider.test, status: 'checking' })
    .whereNotNull('account_id')
    .where('updated_at', '<', before)
    .orderBy('updated_at', 'asc')
    .limit(25)
  for (const account of accounts) {
    try {
      await refreshAccount(account, provider)
    } catch (error) {
      logger.warn({ err: error, account: account.id }, 'could not ask the payment provider')
    }
  }
}
