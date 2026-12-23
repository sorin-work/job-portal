import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { dayText } from '#domain/auditor_file'
import { companiesOf } from '#services/auditor/interviews'
import { MODEL_USES } from '#services/auditor/sources'

/** Applications of accounts deleted before there was a count. Written by the migration. */
export const UNCOUNTED = 'uncounted'

/**
 * An account is about to be deleted, and with it what models suggested about
 * the person. Keeps how much it was, per company and month, so that a file for
 * an auditor can say that something is missing. Call it before anything of the
 * applications is gone.
 */
export async function countBeforeDeletion(
  applicationIds: number[],
  trx: TransactionClientContract
) {
  const companyOf = await companiesOf(applicationIds, trx)
  const counts = new Map<
    string,
    [companyId: number, source: string, month: string, count: number]
  >()
  for (const { key: source, record } of MODEL_USES) {
    if ('none' in record) continue
    for (const { applicationId, at } of await record.rows(applicationIds, {
      trx,
      personOf: () => '',
    })) {
      const companyId = companyOf.get(applicationId)!
      const month = `${dayText(at).slice(0, 7)}-01`
      const key = `${companyId} ${source} ${month}`
      counts.set(key, [companyId, source, month, (counts.get(key)?.[3] ?? 0) + 1])
    }
  }
  // In a fixed order, because two deletions at once may meet in the same rows.
  for (const key of [...counts.keys()].sort()) {
    await trx.rawQuery(
      `INSERT INTO forgotten_suggestions AS known (company_id, source, month, count)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (company_id, source, month) DO UPDATE SET count = known.count + excluded.count`,
      counts.get(key)!
    )
  }
}

/** How many are missing in a period, by the key of the use. */
export async function forgottenIn(
  companyId: number,
  range: { from: Date; to: Date },
  trx: TransactionClientContract
): Promise<Map<string, number>> {
  const rows = await trx
    .from('forgotten_suggestions')
    .where('company_id', companyId)
    .where('month', '>=', dayText(range.from))
    .where('month', '<', dayText(range.to))
    .groupBy('source')
    .select('source')
    .sum('count as count')
  return new Map(rows.map((row) => [row.source, Number(row.count)]))
}
