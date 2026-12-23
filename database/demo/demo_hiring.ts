import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import Job from '#models/job'
import type User from '#models/user'
import type { ApplicationStatus } from '#models/application'
import { renderMarkdown } from '#domain/markdown'
import { slugify } from '#domain/slug'

const TITLE = 'Customer Support Engineer'

const DESCRIPTION = `You help port offices that are stuck, by phone and by email, and you find out why it happened.

## What you will do

- Answer questions about forecasts, imports and reports
- Reproduce faults and write them down so that a developer can fix them
- Keep the help pages up to date

## What we are looking for

- Some experience in technical support
- SQL that goes beyond a single table
- Patience, in Dutch and in English`

const FIRST = ['Ana', 'Bram', 'Chloe', 'Deniz', 'Emil', 'Farah', 'Goran', 'Hanna', 'Idris']
const LAST = ['Aalto', 'Brandt', 'Castro', 'Dekker']

const OUTCOMES: ApplicationStatus[][] = [
  ['reviewing', 'rejected'],
  ['reviewing', 'interview', 'rejected'],
  ['rejected'],
  ['reviewing', 'withdrawn'],
  ['reviewing', 'interview', 'offer', 'hired'],
  ['reviewing', 'rejected'],
  // Somebody was not sure, and looked at the CV again.
  ['reviewing', 'new', 'reviewing', 'rejected'],
  ['reviewing', 'interview', 'withdrawn'],
  ['reviewing'],
]

/** Days until the next move, by the stage they wait in. */
const WAITS: Partial<Record<ApplicationStatus, number[]>> = {
  new: [1, 3, 2, 4],
  reviewing: [16, 9, 21, 13, 28],
  interview: [6, 9, 4],
  offer: [3, 5],
}

/**
 * An advert of last season with thirty-six applicants, so that the page about
 * where hiring gets stuck has something to say: in Reviewing.
 */
export async function seedDemoHiring(actor: User, trx: TransactionClientContract) {
  const company = await Company.query({ client: trx })
    .whereHas('members', (members) => members.where('user_id', actor.id))
    .firstOrFail()
  const now = DateTime.now()
  const publishedAt = now.minus({ days: 170 })
  const job = await Job.create(
    {
      companyId: company.id,
      createdById: actor.id,
      title: TITLE,
      slug: slugify(TITLE),
      description: DESCRIPTION,
      descriptionHtml: renderMarkdown(DESCRIPTION),
      location: 'Rotterdam',
      remotePolicy: 'hybrid',
      employmentType: 'full_time',
      seniority: 'mid',
      tagsText: '',
      status: 'closed',
      advertDays: 90,
      publishedAt: now.minus({ days: 80 }),
      firstPublishedAt: publishedAt,
      expiresAt: now.plus({ days: 10 }),
      closedAt: now.minus({ days: 15 }),
    },
    { client: trx }
  )

  const people = LAST.flatMap((last) => FIRST.map((first) => `${first} ${last}`))
  const users = (await trx
    .insertQuery()
    .table('users')
    .returning(['id', 'full_name', 'email'])
    .multiInsert(
      people.map((name) => ({
        full_name: name,
        email: `${name.toLowerCase().replace(' ', '.')}@example.com`,
        // The same password as every demo account, hashed once.
        password: actor.password,
        role: 'candidate',
        email_verified_at: publishedAt.toJSDate(),
        created_at: publishedAt.toJSDate(),
      }))
    )) as Array<{ id: number; full_name: string; email: string }>

  const histories = users.map((user, index) => {
    const appliedAt = publishedAt.plus({ days: 2 + index * 4, hours: index % 9 })
    const steps = [{ to: 'new' as ApplicationStatus, at: appliedAt }]
    for (const to of OUTCOMES[index % OUTCOMES.length]) {
      const last = steps[steps.length - 1]
      const waits = WAITS[last.to]!
      const at = last.at.plus({ days: waits[index % waits.length], hours: 3 })
      // The latest ones are not that far yet.
      if (at > now) break
      steps.push({ to, at })
    }
    return { user, appliedAt, steps }
  })
  const applications = (await trx
    .insertQuery()
    .table('applications')
    .returning(['id'])
    .multiInsert(
      histories.map(({ user, appliedAt, steps }) => {
        const last = steps[steps.length - 1]
        return {
          job_id: job.id,
          candidate_id: user.id,
          candidate_name: user.full_name,
          candidate_email: user.email,
          cover_letter: 'I like it when somebody hangs up and the problem is gone.',
          status: last.to,
          withdrawn_at: last.to === 'withdrawn' ? last.at.toJSDate() : null,
          created_at: appliedAt.toJSDate(),
          updated_at: last.at.toJSDate(),
        }
      })
    )) as Array<{ id: number }>
  await trx.table('application_status_changes').multiInsert(
    histories.flatMap(({ user, steps }, index) =>
      steps.map(({ to, at }, step) => ({
        application_id: applications[index].id,
        from_status: steps[step - 1]?.to ?? null,
        to_status: to,
        changed_by_id:
          to === 'new' && step === 0 ? user.id : to === 'withdrawn' ? user.id : actor.id,
        created_at: at.toJSDate(),
      }))
    )
  )
}
