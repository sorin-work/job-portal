import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Notification from '#models/notification'
import type User from '#models/user'

/**
 * Something at the bell of the two people most of the demo is about, as the
 * queue would have put it there: ids only.
 */
export async function seedDemoNotifications(
  candidate: User,
  employer: User,
  companyId: number,
  client: TransactionClientContract
) {
  const add = (row: Partial<Notification>, hoursAgo: number, readAt: DateTime | null = null) =>
    Notification.create(
      { ...row, readAt, createdAt: DateTime.now().minus({ hours: hoursAgo }) },
      { client }
    )

  const applications = await client
    .from('applications')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .where({ 'jobs.company_id': companyId, 'applications.status': 'new' })
    .whereNull('applications.anonymised_at')
    .orderBy('applications.id', 'desc')
    .limit(3)
    .select('applications.id')
  for (const [index, { id }] of applications.entries()) {
    await add(
      {
        userId: employer.id,
        companyId,
        mail: 'new_application',
        data: { applicationId: id },
        path: `/employer/applications/${id}`,
        reference: `demo-application-${id}`,
      },
      5 + index * 20,
      index === 2 ? DateTime.now().minus({ hours: 30 }) : null
    )
  }

  const talk = await client
    .from('talks')
    .join('applications', 'applications.id', 'talks.application_id')
    .where({ 'applications.candidate_id': candidate.id, 'talks.status': 'open' })
    .select('talks.id')
    .first()
  if (talk) {
    await add(
      {
        userId: candidate.id,
        mail: 'talk_invitation',
        data: { talkId: talk.id, more: false },
        path: `/talks/${talk.id}`,
        reference: `demo-talk-${talk.id}`,
      },
      3
    )
  }
}
