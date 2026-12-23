import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import ApplicationRejection from '#models/application_rejection'

/** A no that says why, for jonas.berg@example.com and the team to look at. */
export async function seedDemoRejection(client: TransactionClientContract) {
  const application = await Application.query({ client })
    .where('candidate_email', 'jonas.berg@example.com')
    .where('status', 'rejected')
    .preload('history')
    .first()
  const change = application?.history.findLast(({ toStatus }) => toStatus === 'rejected')
  if (!application || !change) return
  await ApplicationRejection.create(
    {
      applicationId: application.id,
      statusChangeId: change.id,
      reason: 'experience',
      message:
        'Most of this job is backend work: APIs under load and slow PostgreSQL queries. Your application is strong on the frontend, and we missed examples of a service you ran in production.',
      createdAt: change.createdAt,
    },
    { client }
  )
}
