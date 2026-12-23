import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import BillingProfile from '#models/billing_profile'
import Engagement from '#models/engagement'
import type User from '#models/user'
import { paidOutside } from '#domain/ledger'
import { openWeeks, writeInvoice } from '#services/invoice_service'
import { post } from '#services/payments/ledger'

/**
 * The first approved week of candidate@example.com is on an invoice that is
 * paid; the second one waits for somebody to make an invoice.
 */
export async function seedDemoInvoices(contractor: User, client: TransactionClientContract) {
  const engagement = await Engagement.query({ client })
    .where('contractor_id', contractor.id)
    .preload('company')
    .preload('contractor')
    .firstOrFail()
  await BillingProfile.createMany(
    [
      { userId: contractor.id, details: 'Elm Road 2\n10115 Berlin\nTax number 12/345/67890' },
      {
        companyId: engagement.companyId,
        details: 'Market Street 1\n20095 Hamburg\nVAT DE000000000',
      },
    ],
    { client }
  )
  const [first] = await openWeeks(client).where('engagement_id', engagement.id).limit(1)
  const invoice = await writeInvoice(engagement, [first], contractor, client)
  await invoice.merge({ status: 'paid', paidAt: DateTime.now(), paidHow: 'outside' }).save()
  await post(client, {
    kind: 'outside',
    of: `${invoice.id}:0`,
    invoice,
    postings: paidOutside(invoice.shares),
  })
}
