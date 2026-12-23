import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'

/**
 * Where labels end by themselves: with the application, and with the yes of
 * a contact from the talent pool. Called inside the transaction of what
 * happened, with the application or the user locked.
 */

/** After an application was withdrawn or loses its name. */
export async function forgetLabelsOf(
  applicationIds: number[],
  trx: TransactionClientContract
): Promise<void> {
  await remove(
    trx.from('labelled_people').whereIn('application_id', applicationIds).select('id'),
    trx
  )
}

/**
 * After somebody switched the talent pool off or hides from a company. The
 * pages leave them out from that moment on their own; this deletes what would
 * be stored about somebody whom nobody can find to take it off again.
 */
export async function labelsAfterHiding(
  userId: number,
  isVisibleTo: (company: Company) => Promise<boolean>,
  trx: TransactionClientContract
): Promise<void> {
  const labelled = () =>
    trx
      .from('labelled_people')
      .join('contact_requests', 'contact_requests.id', 'labelled_people.contact_request_id')
      .where('contact_requests.candidate_id', userId)
  const companies = await Company.query({ client: trx }).whereIn(
    'id',
    labelled().select('contact_requests.company_id')
  )
  for (const company of companies) {
    if (await isVisibleTo(company)) continue
    await remove(
      labelled().where('contact_requests.company_id', company.id).select('labelled_people.id'),
      trx
    )
  }
}

type Rows = ReturnType<TransactionClientContract['from']>

/**
 * Merging two labels touches the same rows. Both take them in the order of
 * their ids, so neither waits for the other.
 */
export async function remove(rows: Rows, trx: TransactionClientContract): Promise<number> {
  const found = await trx
    .from('labelled_people')
    .whereIn('id', rows)
    .orderBy('id')
    .forUpdate()
    .select('id')
  await trx
    .from('labelled_people')
    .whereIn(
      'id',
      found.map((row) => row.id as number)
    )
    .delete()
  return found.length
}
