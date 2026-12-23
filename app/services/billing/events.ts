import type { IncomingHttpHeaders } from 'node:http'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import BillingAccount from '#models/billing_account'
import { defineJob } from '#services/background/queue'
import { syncAccount } from '#services/billing/billing_service'
import type { BillingProvider } from '#services/billing/provider'
import { billing } from '#services/billing/registry'

/**
 * Events about plans. They come late, twice and in any order, so one only
 * says whom to ask about. Before the answer to the provider an event is stored
 * together with the job for it, so none is lost and none counts twice.
 */

const KEEP_DAYS = 90

export async function receiveBillingWebhook(
  provider: BillingProvider,
  rawBody: string,
  headers: IncomingHttpHeaders
) {
  const event = provider.parseWebhook(rawBody, headers)
  if (!event) return
  await db.transaction(async (trx) => {
    await trx.rawQuery(
      `INSERT INTO billing_events (provider, event_id, customer_id, received_at)
       VALUES (?, ?, ?, now()) ON CONFLICT (provider, event_id) DO NOTHING`,
      [provider.name, event.id, event.customerId]
    )
    const row = await trx
      .from('billing_events')
      .where({ provider: provider.name, event_id: event.id })
      .firstOrFail()
    // Sent again because we never said that we have it, or because the job failed.
    if (!row.processed_at) await queueEvent(row.id, trx)
  })
}

function queueEvent(id: number, client?: TransactionClientContract) {
  // A key per event and not per company: a job that is running may have asked
  // the provider before this event happened.
  return billingEventJob.add({ eventId: id }, { client, key: `billing-event:${id}` })
}

export const billingEventJob = defineJob<{ eventId: number }>('billing_event', {
  retryAfter: [1, 5, 15, 60, 240],
  async run({ eventId }) {
    const row = await db.from('billing_events').where('id', eventId).first()
    const inUse = billing()
    if (!row || row.processed_at || inUse?.provider.name !== row.provider) return
    // Not one of ours: the account at the provider may be used for other things,
    // and a customer we have closed is nobody any more.
    const account = await BillingAccount.query()
      .where({
        provider: row.provider,
        test: inUse!.provider.test,
        customer_id: row.customer_id,
      })
      .first()
    if (account) await syncAccount(account.id, inUse!)
    await db.from('billing_events').where('id', eventId).update({ processed_at: new Date() })
  },
})

/** For the scheduler: events whose job has given up, and those nobody needs any more. */
export async function tidyBillingEvents(now = DateTime.now()) {
  const waiting = await db
    .from('billing_events')
    .whereNull('processed_at')
    .where('received_at', '<', now.minus({ hours: 6 }).toJSDate())
    .where('received_at', '>', now.minus({ days: 30 }).toJSDate())
    .orderBy('id')
    .limit(100)
    .select('id')
  for (const row of waiting) await queueEvent(row.id)
  await db
    .from('billing_events')
    .where('received_at', '<', now.minus({ days: KEEP_DAYS }).toJSDate())
    .delete()
}
