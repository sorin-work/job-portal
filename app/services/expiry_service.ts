import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

/**
 * Marks published adverts whose run has ended as expired. Search already
 * hides them by date, so this is about the employer's view and the status
 * shown on the advert; running it late does no harm.
 */
export async function expireJobs(now = DateTime.now()) {
  const rows = await db
    .from('jobs')
    .where('status', 'published')
    .where('expires_at', '<=', now.toJSDate())
    .update({ status: 'expired', updated_at: now.toJSDate() }, ['id'])
  return rows.length
}
