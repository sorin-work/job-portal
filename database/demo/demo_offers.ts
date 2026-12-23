import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import type Job from '#models/job'
import Offer from '#models/offer'
import OfferTemplate from '#models/offer_template'
import type User from '#models/user'
import { markSent, previewOf } from '#services/offer_service'

const PERMANENT = `Dear {{candidate}},

it was good to talk to you, and we would like you to join us as **{{role}}**.

You start on {{start_date}} and work {{hours}} hours per week for {{pay}}, before tax.

## What we agree on

- You work from our office in Rotterdam or from home, as you like, with one day a week together.
- You have 28 days of paid holiday a year, and public holidays on top.
- The first two months are a trial period. After it either side can end the contract with a month's notice.

If something is unclear, call me before you decide. The offer holds until {{valid_until}}.

{{sender}}, {{company}}`

/** A template, and an offer that mira.ionescu@example.com can answer. */
export async function seedDemoOffer(job: Job, sender: User, client: TransactionClientContract) {
  await OfferTemplate.create(
    { companyId: job.companyId, name: 'Permanent position', body: PERMANENT },
    { client }
  )
  const application = await Application.query({ client })
    .where('job_id', job.id)
    .where('candidate_email', 'mira.ionescu@example.com')
    .preload('job', (q) => q.preload('company'))
    .firstOrFail()
  const today = DateTime.utc().startOf('day')
  const draft = await Offer.create(
    {
      applicationId: application.id,
      status: 'draft',
      role: job.title,
      kind: 'employee',
      payCents: 6_800_000,
      payCurrency: 'EUR',
      payPeriod: 'year',
      hoursPerWeek: 38,
      startDate: today.plus({ days: 45 }),
      validUntil: today.plus({ days: 7 }),
      body: PERMANENT,
      createdById: sender.id,
    },
    { client }
  )
  const preview = await previewOf(draft, application, sender, client)
  await markSent(draft, preview, sender, DateTime.now())
}
