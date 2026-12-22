import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import Job from '#models/job'
import Tag from '#models/tag'
import type User from '#models/user'
import { renderMarkdown } from '#domain/markdown'
import { slugify } from '#domain/slug'

const DESCRIPTION = `Our client moves containers between the port and forty warehouses inland. You plan who works when, and what happens when a ship is late.

## What you will do

- Plan the shifts of around sixty people, two weeks ahead
- Rearrange the day when a delivery moves, together with the shift leads
- Keep the hours and the breaks within the rules

## What we are looking for

- Two years or more of planning people or transport
- Calm on the phone, in Dutch and in English
- At home in spreadsheets

We do the first interview; the second one is at the client in Rotterdam.`

/**
 * The company of the board itself, with one advert for a client. Sign in as
 * the admin to work on it.
 */
export async function seedHouseAdvert(admin: User, trx: TransactionClientContract) {
  const company = await Company.create(
    {
      name: 'Job Portal',
      slug: 'job-portal',
      website: null,
      location: 'Rotterdam, Netherlands',
      about: 'We run this site. Now and then we look for people ourselves, or for a client.',
      isHouse: true,
    },
    { client: trx }
  )
  const title = 'Warehouse Shift Planner'
  const tags = await Tag.findOrCreateMany(['Planning', 'Logistics'], trx)
  const publishedAt = DateTime.now().minus({ days: 1 })
  const job = await Job.create(
    {
      companyId: company.id,
      createdById: admin.id,
      title,
      slug: slugify(title),
      description: DESCRIPTION,
      descriptionHtml: renderMarkdown(DESCRIPTION),
      client: 'a logistics company in Rotterdam',
      location: 'Rotterdam',
      remotePolicy: 'onsite',
      employmentType: 'full_time',
      seniority: 'mid',
      salaryMin: 38_000,
      salaryMax: 45_000,
      salaryCurrency: 'EUR',
      salaryPeriod: 'year',
      tagsText: tags.map((tag) => tag.name).join(' '),
      status: 'published',
      advertDays: 30,
      publishedAt,
      expiresAt: publishedAt.plus({ days: 30 }),
    },
    { client: trx }
  )
  await job.related('tags').sync(tags.map((tag) => tag.id))
}
