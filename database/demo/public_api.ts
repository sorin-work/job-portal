import type { TransactionClientContract } from '@adonisjs/lucid/types/database'

/**
 * The demo applications count as sent with today's form, so that somebody who
 * tries the API sees whole ones. There is no demo token: it would be a
 * password that everybody knows.
 */
export async function seedPublicApi(trx: TransactionClientContract) {
  await trx.from('applications').whereNull('anonymised_at').update({ fetchable: true })
}
