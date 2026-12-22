import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { sameName } from '#domain/identity'

/**
 * Takes the badge away when the profile name becomes another one. Called by
 * the User model, so no place that renames someone can forget it.
 *
 * The user row is locked before the checks are looked at, in the same order
 * as when a result is recorded (see verification_service.ts).
 */
export async function markNameChanged(
  trx: TransactionClientContract | undefined,
  userId: number,
  before: string,
  after: string
) {
  if (sameName(before, after)) return
  const client = trx ?? db
  await client.from('users').where('id', userId).forUpdate().select('id')
  await client
    .from('identity_verifications')
    .where('user_id', userId)
    .whereIn('name_match', ['matches', 'differs'])
    .update({ name_match: 'outdated', updated_at: new Date() })
}
