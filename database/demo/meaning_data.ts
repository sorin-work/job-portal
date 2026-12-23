import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { MEANING_TERMS } from '#domain/meaning'

/**
 * Three demo candidates agreed to be matched by meaning. Their vectors are not
 * here: an admin chooses a model and starts it. Outside of production
 * `LLM_KIND=fake` is enough for that.
 */
const AGREED = ['candidate@example.com', 'mira.ionescu@example.com', 'tom.okafor@example.com']

export async function seedMeaningConsents(trx: TransactionClientContract) {
  const users = await trx.from('users').whereIn('email', AGREED).select('id')
  await trx
    .table('meaning_consents')
    .multiInsert(
      users.map(({ id }) => ({ user_id: id, terms: MEANING_TERMS, agreed_at: new Date() }))
    )
}
