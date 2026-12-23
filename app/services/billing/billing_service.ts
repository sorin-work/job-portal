import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import BillingAccount from '#models/billing_account'
import type Company from '#models/company'
import BillingNotification, { type BillingNews } from '#mails/billing_notification'
import { isLive, isUnpaid, mainSubscription, planOfPrice, type Plans } from '#domain/plans'
import { defineJob } from '#services/background/queue'
import type { BillingProvider, CustomerState } from '#services/billing/provider'
import { billing, type Billing } from '#services/billing/registry'
import { absoluteUrl } from '#services/links'
import { PaymentProviderError } from '#services/payments/provider'

/**
 * The subscriptions of companies. What the provider says when it is asked is
 * the truth; an event is only a reason to ask, and the page somebody comes back
 * to is not even that. Everything that changes an account locks its row, and no
 * lock is held while the provider is asked.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class BillingRefused extends Error {}

export const BILLING_PAGE = '/employer/billing'

/** After this the provider has closed a page to pay on. */
const PAGE_HOURS = 25

export function accountOf(companyId: number, { provider }: Billing) {
  return BillingAccount.query()
    .where({ company_id: companyId, provider: provider.name, test: provider.test })
    .first()
}

/* --------------------------------------------------------- choosing a plan */

/**
 * The provider's page on which the company pays for a plan. Whoever comes
 * second, with another click or from the same team, gets the page of the first;
 * for another plan the first page is closed. So there is never more than one
 * page that could be paid, and never a second subscription.
 */
export async function startCheckout(company: Company, planKey: string): Promise<string> {
  const { provider, plans } = inUse()
  if (company.isHouse) throw new BillingRefused('Our own company has no limits and needs no plan.')
  const price = plans.paid.find(({ key }) => key === planKey)?.prices[0]
  if (!price) throw new BillingRefused('This plan is not offered any more.')

  const { id } = await withCustomer(company, provider)
  // A plan that we have not heard of yet must not be sold twice.
  await syncAccount(id, inUse())

  for (let round = 0; round < 3; round++) {
    const account = await claimPage(id, price)
    // A customer that was deleted at the provider a moment ago.
    if (!account.customerId) await withCustomer(company, provider)
    const page = await pageFor(account, provider)
    if (page.status === 'complete') throw new BillingRefused(ON_ITS_WAY)
    if (page.url && account.checkoutPrice === price) return page.url
    if (page.status === 'open') await closePage(page.id, provider)
    await forgetPage(account)
  }
  throw new PaymentProviderError(`${provider.name}: no usable page to pay on`, true)
}

const ON_ITS_WAY =
  'Somebody has just chosen a plan. We are waiting for the confirmation; look again in a minute.'

function inUse(): Billing {
  const found = billing()
  if (!found) throw new BillingRefused('This site has no plans.')
  return found
}

/** The account with a customer at the provider. */
async function withCustomer(company: Company, provider: BillingProvider) {
  const which = { company_id: company.id, provider: provider.name, test: provider.test }
  await db.rawQuery(
    `INSERT INTO billing_accounts (company_id, provider, test, reference, created_at)
     VALUES (:company_id, :provider, :test, :reference, now()) ON CONFLICT DO NOTHING`,
    { ...which, reference: randomUUID() } as any
  )
  const find = () => BillingAccount.query().where(which).firstOrFail()
  const account = await find()
  if (account.closingAt) throw new BillingRefused(CLOSING)
  if (account.customerId) return account
  const { reference } = account
  const { customerId } = await provider.createCustomer({ reference, name: company.name })
  await BillingAccount.query()
    .where({ id: account.id, reference })
    .whereNull('customer_id')
    .update({ customer_id: customerId, updated_at: new Date() })
  return find()
}

const CLOSING =
  'The plan this company had before is being ended. Please try again in a few minutes.'

/** The page that somebody has opened already, or the right to open one. */
async function claimPage(id: number, price: string) {
  return db.transaction(async (trx) => {
    const account = await lockAccount(id, trx)
    if (account.closingAt) throw new BillingRefused(CLOSING)
    if (account.status === 'incomplete') throw new BillingRefused(ON_ITS_WAY)
    if (isLive(account.status)) {
      throw new BillingRefused(
        'Your company has a plan already. Change it with "Change the plan or the card".'
      )
    }
    // Stored before the provider hears of it, so that a retry uses the same key.
    if (!account.checkoutReference) {
      account.merge({
        checkoutReference: randomUUID(),
        checkoutPrice: price,
        checkoutId: null,
        checkoutAt: DateTime.now(),
      })
      await account.save()
    }
    return account
  })
}

async function pageFor(account: BillingAccount, provider: BillingProvider) {
  if (account.checkoutId) {
    return { id: account.checkoutId, ...(await provider.readCheckout(account.checkoutId)) }
  }
  const { customerId } = await BillingAccount.findOrFail(account.id)
  let page
  try {
    // From the stored row only, so a retry sends exactly the same.
    page = await provider.createCheckout({
      reference: account.checkoutReference!,
      customerId: customerId!,
      price: account.checkoutPrice!,
      paidUrl: absoluteUrl(`${BILLING_PAGE}?paid=1`),
      backUrl: absoluteUrl(BILLING_PAGE),
    })
  } catch (error) {
    // Refused for certain: the next try starts afresh, maybe with another price.
    if (error instanceof PaymentProviderError && error.nothingHappened) await forgetPage(account)
    throw error
  }
  await BillingAccount.query()
    .where({ id: account.id, checkout_reference: account.checkoutReference })
    .update({ checkout_id: page.id })
  return page
}

async function closePage(id: string, provider: BillingProvider) {
  try {
    await provider.closeCheckout(id)
  } catch (error) {
    if (!(error instanceof PaymentProviderError) || !error.nothingHappened) throw error
    // Paid between the question and now.
    throw new BillingRefused(ON_ITS_WAY)
  }
}

/** A page that was paid is no problem here: what was bought ends right after. */
async function closeForGood(id: string, provider: BillingProvider) {
  try {
    await provider.closeCheckout(id)
  } catch (error) {
    if (!(error instanceof PaymentProviderError) || !error.nothingHappened) throw error
  }
}

async function forgetPage({ id, checkoutReference }: BillingAccount) {
  await BillingAccount.query()
    .where({ id, checkout_reference: checkoutReference })
    .update({ ...NO_PAGE_COLUMNS, updated_at: new Date() })
}

const NO_PAGE = { checkoutReference: null, checkoutPrice: null, checkoutId: null, checkoutAt: null }
const NO_PAGE_COLUMNS = {
  checkout_reference: null,
  checkout_price: null,
  checkout_id: null,
  checkout_at: null,
}

/** Where the owners change the plan or the card, see their bills and cancel. */
export async function openPortal(companyId: number): Promise<string> {
  const found = inUse()
  const account = await accountOf(companyId, found)
  if (!account?.customerId || account.closingAt) {
    throw new BillingRefused('Your company has no plan here yet.')
  }
  return found.provider.portalUrl({
    customerId: account.customerId,
    returnUrl: absoluteUrl(BILLING_PAGE),
  })
}

/* ---------------------------------------------------------- what happened */

function lockAccount(id: number, trx: TransactionClientContract) {
  return BillingAccount.query({ client: trx }).where('id', id).forUpdate().firstOrFail()
}

const ROUNDS = 5

/**
 * Asks the provider about a company and writes the answer down. If somebody
 * else has written one meanwhile, ours may be the older one, and it is asked
 * again.
 */
export async function syncAccount(id: number, { provider, plans }: Billing) {
  await db.from('billing_accounts').where('id', id).update({ asked_at: new Date() })
  for (let round = 0; round < ROUNDS; round++) {
    const account = await BillingAccount.find(id)
    if (!account?.customerId) return
    if (account.provider !== provider.name || account.test !== provider.test) return
    const state = await provider.readCustomer(account.customerId)
    if (await record(account, state, plans)) return
  }
  throw new Error('the subscription changed again and again while it was read')
}

/** False when the account has changed since `seen` was read. */
async function record(seen: BillingAccount, state: CustomerState, plans: Plans) {
  return db.transaction(async (trx) => {
    const account = await lockAccount(seen.id, trx)
    if (account.syncCount !== seen.syncCount) return false

    const before = account.status
    const main = mainSubscription(state.subscriptions, plans)
    const status = main?.status ?? (state.gone && before ? 'canceled' : null)
    const now = DateTime.now()
    account.merge({
      syncCount: account.syncCount + 1,
      status,
      plan: main ? planOf(account, main, plans) : account.plan,
      subscriptionId: main?.id ?? account.subscriptionId,
      price: main?.price ?? account.price,
      periodEndsAt: main?.periodEndsAt ? DateTime.fromJSDate(main.periodEndsAt) : null,
      endsAt: main?.endsAt ? DateTime.fromJSDate(main.endsAt) : null,
      unpaidSince: isUnpaid(status) ? (account.unpaidSince ?? now) : null,
    })
    // The next one gets a customer of its own; events about this one are old news.
    if (state.gone) account.merge({ customerId: null, reference: randomUUID() })
    const pageIsOver = account.checkoutAt && account.checkoutAt < now.minus({ hours: PAGE_HOURS })
    if (isLive(status) || state.gone || pageIsOver) account.merge(NO_PAGE)
    await account.save()

    if (state.subscriptions.filter((one) => isLive(one.status)).length > 1) {
      logger.error({ company: account.companyId }, 'a company pays for two plans at once')
    }
    // Nobody is there to read it.
    if (account.closingAt) return true
    if (isUnpaid(status) && !isUnpaid(before)) await tell(account.companyId, 'payment_failed', trx)
    const ended = isLive(before) && before !== 'incomplete' && !isLive(status)
    if (ended) await tell(account.companyId, 'ended', trx)
    return true
  })
}

function planOf(
  account: BillingAccount,
  main: { id: string; price: string | null; status: BillingAccount['status'] },
  plans: Plans
) {
  const plan = planOfPrice(plans, main.price)
  if (plan) return plan.key
  if (isLive(main.status)) {
    logger.error(
      { company: account.companyId, price: main.price },
      'a company pays a price that belongs to no plan; add it to the variable of the plan'
    )
  }
  // Somebody took the price of a running subscription out of the settings.
  return account.subscriptionId === main.id ? account.plan : null
}

async function tell(companyId: number, news: BillingNews, trx: TransactionClientContract) {
  const message = await BillingNotification.about(companyId, news, trx)
  if (message) await mail.sendLater(message, { client: trx })
}

/* ------------------------------------------------------ when nobody is left */

/**
 * Nobody is left in the company, so nobody must go on paying for it: its
 * subscription ends at once and the customer is deleted at the provider, with
 * the card. Part of whatever makes the last person go. The provider is asked by
 * a job, which goes on trying.
 */
export async function endBilling(companyId: number, trx?: TransactionClientContract) {
  const client = trx ?? db
  const now = new Date()
  const rows = await client
    .from('billing_accounts')
    .where('company_id', companyId)
    .whereNotNull('customer_id')
    .whereNull('closing_at')
    .update({ closing_at: now, updated_at: now }, ['id'])
  for (const { id } of rows) await queueClosing(id, trx)
}

export function queueClosing(accountId: number, client?: TransactionClientContract) {
  return billingCloseJob.add({ accountId }, { client, key: `billing-close:${accountId}` })
}

export const billingCloseJob = defineJob<{ accountId: number }>('billing_close', {
  retryAfter: [1, 5, 15, 60, 240],
  async run({ accountId }) {
    const provider = billing()?.provider
    const account = await BillingAccount.find(accountId)
    if (!account?.closingAt) return
    if (account.provider !== provider?.name || account.test !== provider.test) {
      logger.error(
        { company: account.companyId, provider: account.provider },
        'a plan of a company without people cannot be ended: its provider is switched off'
      )
      return
    }
    if (account.checkoutId) await closeForGood(account.checkoutId, provider)
    if (account.customerId) await provider.closeCustomer(account.customerId)
    await db.transaction(async (trx) => {
      const closed = await lockAccount(account.id, trx)
      closed.merge({
        ...NO_PAGE,
        customerId: null,
        reference: randomUUID(),
        status: closed.status && 'canceled',
        endsAt: null,
        unpaidSince: null,
        closingAt: null,
        // Whoever is asking about it now has an answer that is too old.
        syncCount: closed.syncCount + 1,
      })
      await closed.save()
    })
  },
})
