import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import { tidyEvents } from '#services/payments/events'
import { checkLedger } from '#services/payments/ledger'
import { syncUnsettled } from '#services/payments/payment_service'
import { refreshUnsettledAccounts } from '#services/payments/payout_accounts'
import { queueStalledPayouts } from '#services/payments/payout_service'
import { paymentProvider } from '#services/payments/registry'

/**
 * For the scheduler: finishes what a lost event, a provider that was down or a
 * worker that died has left open. Does nothing without a provider.
 */
export async function keepMoneyMoving(now = DateTime.now()) {
  const provider = paymentProvider()
  if (!provider) return
  await syncUnsettled(now)
  await refreshUnsettledAccounts(provider, now.minus({ minutes: 30 }).toJSDate())
  await queueStalledPayouts(now)
  await tidyEvents(now)
}

/** Says so in the log when the ledger does not add up. Returns the number of problems. */
export async function watchLedger() {
  const { problems } = await checkLedger()
  if (problems.length)
    logger.error({ problems: problems.slice(0, 20) }, 'the ledger does not add up')
  return problems.length
}
