import db from '@adonisjs/lucid/services/db'
import type { DatabaseQueryBuilderContract } from '@adonisjs/lucid/types/querybuilder'
import type { ApplicationStatus } from '#models/application'
import { onlyAdverts, type Team } from '#services/team_scope'
import {
  WAITING_STAGES,
  hiringReport,
  periodStart,
  stepNumbers,
  type Applicant,
  type HiringReport,
  type Period,
  type StepNumbers,
  type StepRow,
} from '#domain/hiring_report'

/**
 * Fetches what the hiring report is made of. The calculation is in
 * app/domain/hiring_report.ts; here are only the queries, each of them for all
 * applicants at once. Who made a move is never read.
 */

export type HiringJob = {
  id: number
  title: string
  client: string | null
  status: string
  firstPublishedAt: Date | null
}

/** Adverts that have been up at some time, the newest first. Drafts have no applicants. */
export async function hiringJobs(team: Team): Promise<HiringJob[]> {
  const rows = await onlyAdverts(db.from('jobs').where('company_id', team.company.id), team)
    .whereNot('status', 'draft')
    .orderBy('id', 'desc')
    .select('id', 'title', 'client', 'status')
    // Rows made around the publish button, such as the demo data, lack it.
    .select(db.raw('coalesce(first_published_at, published_at) as up_since'))
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    client: row.client,
    status: row.status,
    firstPublishedAt: row.up_since,
  }))
}

export async function hiringNumbers(
  jobs: HiringJob[],
  period: Period,
  now = new Date()
): Promise<{ report: HiringReport; steps: StepNumbers[] }> {
  const since = periodStart(period, now)
  const jobIds = jobs.map((job) => job.id)
  const upSince = new Map(
    jobs
      .filter((job) => job.firstPublishedAt !== null)
      .map((job) => [job.id, job.firstPublishedAt!.getTime()])
  )
  const applicants = await loadApplicants(jobIds, since)
  return {
    report: hiringReport(applicants, upSince, since, now),
    steps: stepNumbers(await loadSteps(jobIds, since, now)),
  }
}

/** Names for the few who are listed. */
export async function namesOf(applicationIds: number[]) {
  if (applicationIds.length === 0) return new Map<number, string>()
  const rows = await db
    .from('applications')
    .whereIn('id', applicationIds)
    .select('id', 'candidate_name')
  return new Map(rows.map((row) => [row.id as number, row.candidate_name as string]))
}

/** Who applied since then, and everyone else who still waits or was hired. */
async function loadApplicants(jobIds: number[], since: Date | null): Promise<Applicant[]> {
  if (jobIds.length === 0) return []
  const query = db
    .from('applications as a')
    .leftJoin('application_status_changes as c', 'c.application_id', 'a.id')
    .whereIn('a.job_id', jobIds)
    .groupBy('a.id')
    .orderBy('a.id')
    .select('a.id', 'a.job_id', 'a.status', 'a.created_at', 'a.withdrawn_at', 'a.anonymised_at')
    .select(
      db.raw('array_agg(c.to_status order by c.id) as steps'),
      db.raw('array_agg(extract(epoch from c.created_at)::float8 * 1000 order by c.id) as times')
    )
  if (since) {
    query.where((where) =>
      where.where('a.created_at', '>=', since).orWhereIn('a.status', [...WAITING_STAGES, 'hired'])
    )
  }
  const rows = await query
  return rows.map((row) => ({
    id: row.id,
    jobId: row.job_id,
    status: row.status,
    appliedAt: row.created_at.getTime(),
    withdrawnAt: row.withdrawn_at?.getTime() ?? null,
    anonymisedAt: row.anonymised_at?.getTime() ?? null,
    // Without a history the join leaves one empty row.
    moves: (row.steps as Array<ApplicationStatus | null>).flatMap((to, index) =>
      to ? [{ to, at: row.times[index] as number }] : []
    ),
  }))
}

/**
 * Interviews, exercises, video questions and cases of those who applied since then,
 * counted by what they look like. What they mean is decided by `stepNumbers`.
 */
async function loadSteps(jobIds: number[], since: Date | null, now: Date): Promise<StepRow[]> {
  if (jobIds.length === 0) return []
  const open = db.raw(`a.status in (${WAITING_STAGES.map(() => '?').join(', ')}) as open`, [
    ...WAITING_STAGES,
  ])
  // An invitation that was still good when the application ended did not run out.
  const overdue = (alias: string) =>
    db.raw(
      `${alias}.expires_at <= least(?, (
        select max(c.created_at) from application_status_changes c
        where c.application_id = a.id and c.to_status in ('hired', 'rejected', 'withdrawn')
          and a.status = c.to_status)) as overdue`,
      [now]
    )
  const of = (table: string, kind: string): DatabaseQueryBuilderContract<any> => {
    const query = db
      .from(`${table} as s`)
      .join('applications as a', 'a.id', 's.application_id')
      .whereIn('a.job_id', jobIds)
      .select(db.raw('? as kind', [kind]), open, overdue('s'))
    if (since) query.where('a.created_at', '>=', since)
    return query
  }
  const counted = async (rows: DatabaseQueryBuilderContract<any>) =>
    db
      .from(rows.as('steps'))
      .groupBy('kind', 'status', 'end_reason', 'started', 'open', 'overdue')
      .select('kind', 'status', 'end_reason', 'started', 'open', 'overdue')
      .count('* as total')
  const started = db.raw('s.started_at is not null as started')
  const lists = [
    await counted(of('interviews', 'interview').select('s.status', 's.end_reason', started)),
    await counted(of('coding_attempts', 'exercise').select('s.status', 's.end_reason', started)),
    await counted(
      of('video_requests', 'video').select(
        db.raw("case when s.sent_at is null then 'invited' else 'finished' end as status"),
        db.raw('null as end_reason'),
        db.raw('null::boolean as started')
      )
    ),
    await counted(of('case_attempts', 'case').select('s.status', 's.end_reason', started)),
  ]
  return lists.flat().map((row) => ({
    kind: row.kind,
    status: row.status,
    endReason: row.end_reason,
    started: row.started,
    overdue: row.overdue,
    applicationOpen: row.open,
    total: Number(row.total),
  }))
}
