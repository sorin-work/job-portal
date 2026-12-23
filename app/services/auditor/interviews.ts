import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { shownOnEach } from '#services/general_interview_service'
import { OWN_MODEL_NAME } from '#services/llm/company_connection'

export type AuditedInterview = {
  id: number
  applicationId: number
  companyId: number
  kind: 'for the advert' | 'general interview'
  /** The applicant asked for a person: nobody sees what a model suggested. */
  askedForPerson: boolean
  /** The model of the last question, all that older interviews know. */
  model: string | null
  connectionName: string | null
}

/**
 * The interviews of these applications that are over, as far as their company
 * may know of them. For a general one that is only what `shownOnEach` answers, so
 * the file says as little as the pages about other attempts.
 */
export async function auditedInterviews(
  applicationIds: number[],
  trx: TransactionClientContract
): Promise<AuditedInterview[]> {
  const own = await trx
    .from('interviews')
    .join('applications', 'applications.id', 'interviews.application_id')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .whereIn('interviews.application_id', applicationIds)
    .whereIn('interviews.status', ['finished', 'person'])
    .orderBy('interviews.id')
    .select('interviews.id', 'interviews.application_id', 'interviews.status', 'jobs.company_id')
    .select('interviews.model', 'interviews.connection_name')
  const companyOf = await companiesOf(applicationIds, trx)

  const all: AuditedInterview[] = own.map((row) => ({
    id: row.id,
    applicationId: row.application_id,
    companyId: row.company_id,
    kind: 'for the advert',
    askedForPerson: row.status === 'person',
    model: row.model,
    connectionName: row.connection_name,
  }))
  for (const [applicationId, interviews] of await shownOnEach(applicationIds, trx)) {
    for (const interview of interviews) {
      all.push({
        id: interview.id,
        applicationId,
        companyId: companyOf.get(applicationId)!,
        kind: 'general interview',
        askedForPerson: false,
        model: interview.model,
        connectionName: interview.connectionName,
      })
    }
  }
  return all
}

export async function companiesOf(applicationIds: number[], trx: TransactionClientContract) {
  const rows: Array<{ id: number; company_id: number }> = await trx
    .from('applications')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .whereIn('applications.id', applicationIds)
    .select('applications.id', 'jobs.company_id')
  return new Map(rows.map((row) => [row.id, row.company_id]))
}

/** Whether it was the company's own model. Null when no name is known. */
export function isOwn(connectionName: string | null) {
  return connectionName === null ? null : connectionName === OWN_MODEL_NAME
}

export function groupBy<Row, Key>(rows: Row[], key: (row: Row) => Key) {
  const groups = new Map<Key, Row[]>()
  for (const row of rows) {
    const group = groups.get(key(row))
    if (group) group.push(row)
    else groups.set(key(row), [row])
  }
  return groups
}
