import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import { monthOf } from '#domain/llm_usage'
import BillingAccount from '#models/billing_account'
import { endBilling, queueClosing, syncAccount } from '#services/billing/billing_service'
import { tidyBillingEvents } from '#services/billing/events'
import { billing, type Billing } from '#services/billing/registry'
import { PaymentProviderError } from '#services/payments/provider'

/** Searches and notices of earlier months decide nothing any more. */
const KEEP_MONTHS = 2
const AT_ONCE = 50

/**
 * For the scheduler: finds out what a lost event, a provider that was down or
 * a worker that died has left open. Does nothing without a provider.
 */
export async function keepPlansRight(now = DateTime.now()) {
  const oldest = monthOf(now.minus({ months: KEEP_MONTHS }).toJSDate())
  await db.from('talent_search_uses').where('month', '<', oldest).delete()
  await db.from('interview_limit_notices').where('month', '<', oldest).delete()

  const inUse = billing()
  if (!inUse) return
  await endAbandoned(inUse)
  await askAgain(inUse, now)
  await tidyBillingEvents(now)
}

const accountsOf = ({ provider }: Billing) =>
  BillingAccount.query().where({ provider: provider.name, test: provider.test })

const customersOf = (inUse: Billing) => accountsOf(inUse).whereNotNull('customer_id')

/**
 * Companies without people that still pay, whichever way the last one went, and
 * those whose job has given up.
 */
async function endAbandoned(inUse: Billing) {
  const abandoned = await customersOf(inUse)
    .whereNull('closing_at')
    .whereNotExists((members) =>
      members
        .from('company_members')
        .whereColumn('company_members.company_id', 'billing_accounts.company_id')
    )
  for (const { companyId } of abandoned) await endBilling(companyId)
  const closing = await accountsOf(inUse).whereNotNull('closing_at')
  for (const { id } of closing) await queueClosing(id)
}

/**
 * Every subscription once a day; every half an hour what should have changed by
 * now: somebody was on the page to pay, or the time that is paid for is over.
 */
async function askAgain(inUse: Billing, now: DateTime) {
  const before = (time: object) => now.minus(time).toJSDate()
  const accounts = await customersOf(inUse)
    .whereNull('closing_at')
    .where((due) =>
      due
        .where((soon) =>
          soon
            .where((why) =>
              why
                .whereNotNull('checkout_at')
                .orWhere((over) =>
                  over
                    .where('period_ends_at', '<', now.toJSDate())
                    .whereNotIn('status', ['canceled', 'incomplete_expired', 'paused'])
                )
            )
            .where((asked) =>
              asked.whereNull('asked_at').orWhere('asked_at', '<', before({ minutes: 30 }))
            )
        )
        .orWhere((daily) =>
          daily
            .whereNotIn('status', ['canceled', 'incomplete_expired'])
            .where((asked) =>
              asked.whereNull('asked_at').orWhere('asked_at', '<', before({ hours: 24 }))
            )
        )
    )
    .orderByRaw('asked_at ASC NULLS FIRST, id ASC')
    .limit(AT_ONCE)
  for (const { id } of accounts) {
    try {
      await syncAccount(id, inUse)
    } catch (error) {
      logger.warn({ err: error, account: id }, 'could not ask the provider about a plan')
      // It does not answer, so there is no point in asking about the others.
      if (error instanceof PaymentProviderError && !error.nothingHappened) return
    }
  }
}
