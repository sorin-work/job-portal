import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ApplicationRejection from '#models/application_rejection'
import type ApplicationStatusChange from '#models/application_status_change'
import { cleanMessage, type Explanation } from '#domain/rejection'

/**
 * Keeps what a company says with a rejection, next to the step in the history
 * it belongs to. For moveApplication, which holds the lock of the application
 * and sends the email in the same transaction. Null when there is nothing to
 * keep: another stage, not a word, or nobody left to read it because the
 * account was deleted a moment ago.
 */
export async function recordRejection(
  change: ApplicationStatusChange,
  explanation: Explanation | undefined,
  trx: TransactionClientContract
): Promise<ApplicationRejection | null> {
  if (change.toStatus !== 'rejected' || !explanation) return null
  const { reason } = explanation
  const message = cleanMessage(explanation.message ?? '') || null
  if (!reason && !message) return null
  const application = await trx
    .from('applications')
    .where('id', change.applicationId)
    .select('anonymised_at')
    .first()
  if (application.anonymised_at) return null
  const isDraft = message ? (explanation.isDraft ?? null) : null
  return ApplicationRejection.create(
    { applicationId: change.applicationId, statusChangeId: change.id, reason, message, isDraft },
    { client: trx }
  )
}

/**
 * The candidate deletes their account: what was said to them goes, as the
 * rest of what is about them. Call it with the applications locked.
 */
export async function forgetRejectionsOf(applicationIds: number[], trx: TransactionClientContract) {
  await trx.from('application_rejections').whereIn('application_id', applicationIds).delete()
}
