import type Application from '#models/application'
import ApplicationRejection from '#models/application_rejection'
import type Company from '#models/company'
import type User from '#models/user'
import { canMove } from '#domain/pipeline'
import { reasonText } from '#domain/rejection'
import { targetFor } from '#services/llm/index'

/**
 * The explanation that holds now is the one of the last rejection, while the
 * application is rejected. Reopening ends it without deleting it.
 */
async function currentChangeId(application: Application) {
  if (application.status !== 'rejected') return null
  const last = await application
    .related('history')
    .query()
    .where('to_status', 'rejected')
    .clearOrder()
    .orderBy('id', 'desc')
    .first()
  return last?.id ?? null
}

/** For the team: everything it ever told this applicant, and who can write a draft. */
export async function rejectionsForEmployer(
  application: Application,
  user: User,
  company: Company
) {
  const rows = await ApplicationRejection.query()
    .where('application_id', application.id)
    .preload('change', (q) => q.preload('changedBy'))
    .orderBy('id', 'desc')
  const current = await currentChangeId(application)
  return {
    told: rows.map((row) => ({
      id: row.id,
      reason: reasonText(row.reason),
      message: row.message,
      by: row.change.changedBy?.fullName ?? 'Former member',
      at: row.createdAt.toISO()!,
      current: row.statusChangeId === current,
    })),
    draftsBy: await whoDrafts(application, user, company),
  }
}

/** Whose model would write a draft, so that the form can say where notes go. Null hides it. */
async function whoDrafts(application: Application, user: User, company: Company) {
  if (!user.isVerified || company.isSuspended) return null
  if (application.anonymisedAt || !canMove(application.status, 'rejected')) return null
  const target = await targetFor('rejection', { companyId: company.id })
  return target && (target.own ? ('company' as const) : ('site' as const))
}

/** For the candidate: what the company told them, as long as the rejection stands. */
export async function rejectionForCandidate(application: Application) {
  const current = await currentChangeId(application)
  const row = current && (await ApplicationRejection.findBy('status_change_id', current))
  return row ? { reason: reasonText(row.reason), message: row.message } : null
}
