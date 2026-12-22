import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { IdentityProviderError } from '#services/identity/provider'
import { providerNamed } from '#services/identity/registry'

/**
 * Remembers which sessions the provider has to delete, in the transaction
 * that deletes the account. From then on nothing connects them to a person
 * on our side.
 */
export async function queueRedactions(trx: TransactionClientContract, userId: number) {
  const checks = await trx
    .from('identity_verifications')
    .where('user_id', userId)
    .whereNotNull('provider_session_id')
    .select('provider', 'provider_session_id')
  if (checks.length === 0) return
  await trx.table('identity_redactions').multiInsert(
    checks.map((check) => ({
      provider: check.provider,
      provider_session_id: check.provider_session_id,
      created_at: new Date(),
    }))
  )
}

/**
 * Asks the providers to delete what is in the queue. What fails is tried
 * again an hour later, then two, up to once a day, until it works.
 */
export async function sendRedactions() {
  const due = await db
    .from('identity_redactions')
    .where((q) =>
      q
        .whereNull('last_attempt_at')
        .orWhereRaw("last_attempt_at < now() - least(attempts, 24) * interval '1 hour'")
    )
    .orderBy('id')
    .limit(25)

  let done = 0
  for (const row of due) {
    try {
      const provider = providerNamed(row.provider)
      if (!provider) throw new IdentityProviderError(`${row.provider}: not configured any more`)
      await provider.redactSession(row.provider_session_id)
      await db.from('identity_redactions').where('id', row.id).delete()
      done += 1
    } catch (error) {
      await db
        .from('identity_redactions')
        .where('id', row.id)
        .update({ attempts: row.attempts + 1, last_attempt_at: new Date() })
      logger.warn(
        { err: error, redaction: row.id, attempts: row.attempts + 1 },
        'the identity provider has not deleted a session of a deleted account yet'
      )
    }
  }
  return done
}
