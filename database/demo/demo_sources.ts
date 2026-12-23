import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type User from '#models/user'

/** Every fourth applicant of the demo company came from its own site. */
export async function seedDemoSources(actor: User, trx: TransactionClientContract) {
  await trx
    .from('applications')
    .whereNull('anonymised_at')
    .whereRaw('id % 4 = 0')
    .whereIn(
      'job_id',
      trx
        .from('jobs')
        .whereIn(
          'company_id',
          trx.from('company_members').where('user_id', actor.id).select('company_id')
        )
        .select('id')
    )
    .update({ source: 'company_site' })
}
